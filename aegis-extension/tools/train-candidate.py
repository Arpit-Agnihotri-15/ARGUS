"""Offline experiment only. The extension never loads these outputs."""
import csv
import hashlib
import json
import os
import pathlib
import subprocess
import sys

for name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[name] = "1"

import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix

ROOT = pathlib.Path(__file__).resolve().parents[1]


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def runtime(code, payload):
    # Use the browser's canonicalizer for every input and its scorer for the holdout.
    proc = subprocess.run(
        ["node", "-e", """const lib=require('./lib/aiPhishingClassifier');
        const data=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
        """ + code], cwd=ROOT, input=json.dumps(payload).encode(),
        stdout=subprocess.PIPE, check=True)
    return json.loads(proc.stdout)


def train(source, destination):
    require(not destination.resolve().is_relative_to(ROOT.parent),
            "Keep private vocabulary outside the repository")
    with source.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f, strict=True))
    require(rows and set(rows[0]) == {"text", "label", "group", "split"},
            "Expected text,label,group,split")
    texts = [r["text"] for r in rows]
    clean = runtime("console.log(JSON.stringify(data.map(t=>lib.tokenizeAegisAiText(t).join(' '))))", texts)
    seen, groups = {}, {}
    for i, (row, text) in enumerate(zip(rows, clean)):
        split, label, group = row["split"], row["label"], row["group"].strip().casefold()
        require(text and group and label in ("legitimate", "phishing")
                and split in ("train", "test"), f"Invalid row {i+2}")
        require(groups.setdefault(group, split) == split, "Group crosses split")
        require(text not in seen, "Duplicate canonical text, deduplicate before fitting")
        seen[text] = label
    x, y = {}, {}
    for split in ("train", "test"):
        indices = [i for i, row in enumerate(rows) if row["split"] == split]
        x[split] = [clean[i] for i in indices]
        y[split] = [int(rows[i]["label"] == "phishing") for i in indices]
        require(set(y[split]) == {0, 1}, "Both labels required in each split")
    vectorizer = TfidfVectorizer(ngram_range=(1, 3), lowercase=False, sublinear_tf=True,
                                 min_df=2, max_features=20000, norm="l2")
    matrix = vectorizer.fit_transform(x["train"])
    clf = LogisticRegression(C=1, solver="liblinear", max_iter=500, random_state=1344)
    clf.fit(matrix, y["train"])
    require(max(clf.n_iter_) < 500, "Training did not converge")
    features = [{"term": t, "weight": float(w), "idf": float(d)}
                for t, w, d in zip(vectorizer.get_feature_names_out(), clf.coef_[0], vectorizer.idf_)]
    model = dict(modelType="tfidf-logistic-regression", modelName="Offline candidate",
                 tokenizer=dict(maxTextCharacters=4000, ngramRange=[1, 3]),
                 thresholds=dict(low=.5, suspicious=.75, high=.95),
                 intercept=float(clf.intercept_[0]), features=features)
    test = [r["text"] for r in rows if r["split"] == "test"]
    scores = runtime("""const engine=lib.createAegisAiClassifier(data.model);
      console.log(JSON.stringify(data.test.map(t=>engine.classify(t).probability)))""",
                     dict(model=model, test=test))
    expected = clf.predict_proba(vectorizer.transform(x["test"]))[:, 1]
    present = [i for i, value in enumerate(scores) if value is not None]
    require(present, "No holdout vocabulary coverage")
    np.testing.assert_allclose([scores[i] for i in present], expected[present], atol=1e-9, rtol=0)
    report = dict(datasetSha256=hashlib.sha256(source.read_bytes()).hexdigest(),
                  sklearn=sklearn.__version__, training=len(y["train"]), holdout=len(test),
                  features=len(features), abstentions=len(test)-len(present),
                  abstainedPhishing=sum(y["test"][i] for i,v in enumerate(scores) if v is None),
                  matrixOrder=["legitimate", "phishing"], scoredOnly={})
    for threshold in model["thresholds"].values():
        report["scoredOnly"][threshold] = confusion_matrix(
            [y["test"][i] for i in present], [int(scores[i] >= threshold) for i in present],
            labels=[0, 1]).tolist()
    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    for name, data in [("candidate", model), ("holdout", report)]:
        (destination / (name+".json")).write_text(json.dumps(data, sort_keys=True), encoding="utf8")
    print(json.dumps(report))


if __name__ == "__main__":
    train(pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]))
