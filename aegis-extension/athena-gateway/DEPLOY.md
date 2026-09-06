# Athena managed gateway deployment

This directory belongs in the root of the A.E.G.I.S. companion Vercel project. It keeps the Gemini provider key on the server so extension users do not enter personal keys.

1. Copy `api/athena.js` into the companion website's `api` directory and merge the supplied `vercel.json` function setting if that project already has a Vercel configuration.
2. In Vercel project settings, create the secret environment variable `GEMINI_API_KEY`.
3. Optionally set `GEMINI_MODEL`; the default is `gemini-3.5-flash`.
4. Redeploy the website.
5. Open `https://argus-theta-three.vercel.app/api/athena`. It must return JSON containing `"ok":true`, `"service":"athena"`, and `"configured":true`.
6. Reload A.E.G.I.S. The Athena status should change to managed mode and ordinary users will not need an API key.

The in-code limiter is only a small abuse-control backstop because serverless instances do not share memory. Before public distribution, configure a Vercel Firewall rate-limit rule for `/api/athena`, set a monthly Gemini budget alert and monitor HTTP 429/5xx rates. Do not put `GEMINI_API_KEY` in the extension, repository, dashboard JavaScript or `vercel.json`.
