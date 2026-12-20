const ELK = require("elkjs/lib/elk.bundled.js");
const fs = require("node:fs");
new ELK().layout(JSON.parse(fs.readFileSync(0, "utf8")))
  .then(graph => process.stdout.write(JSON.stringify(graph)))
  .catch(error => { console.error(error.message); process.exitCode = 1; });
