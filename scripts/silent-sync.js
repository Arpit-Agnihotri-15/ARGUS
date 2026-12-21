var shell = new ActiveXObject("WScript.Shell");
var args = WScript.Arguments;
var command = '"' + args.Item(0) + '" "' + args.Item(1) + '"';
WScript.Quit(shell.Run(command, 0, true));
