"use strict";

/* Runs the tool on live Yahoo prices. Run: node tests/compareTool.live.js TCS.NS 1mo */
const Tool = require("../nse-dashboard/compareTool.js");
const [symbol, period] = process.argv.slice(2);
Tool.run({ symbol, period }).then((r) => console.log(JSON.stringify(r, null, 2)));
