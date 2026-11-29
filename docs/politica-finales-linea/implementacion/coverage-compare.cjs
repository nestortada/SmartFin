// Compares suites, skipped suites/tests and per-suite passed counts between a lab Jest JSON and final runs (by file name).
const path = require('path');
const [labFile, ...finals] = process.argv.slice(2);
const base = name => path.win32.basename(name);
function load(file) {
  const j = require(file);
  return {
    suites: j.testResults.map(t => base(t.name)).sort(),
    skippedSuites: j.testResults.filter(t => t.assertionResults.length && t.assertionResults.every(a => a.status === 'pending')).map(t => base(t.name)).sort(),
    skippedTests: j.testResults.flatMap(t => t.assertionResults.filter(a => a.status === 'pending').map(a => base(t.name) + '::' + a.fullName)).sort(),
    passed: Object.fromEntries(j.testResults.map(t => [base(t.name), t.assertionResults.filter(a => a.status === 'passed').length])),
  };
}
const lab = load(labFile);
console.log('lab skipped suites (' + lab.skippedSuites.length + '): ' + lab.skippedSuites.join(', '));
for (const file of finals) {
  const r = load(file);
  const changed = Object.keys(lab.passed).filter(k => r.passed[k] !== lab.passed[k]).map(k => `${k}: ${lab.passed[k]} -> ${r.passed[k]}`);
  console.log(path.basename(file), JSON.stringify({
    onlyInFinal: r.suites.filter(x => !lab.suites.includes(x)).map(x => `${x} (${r.passed[x]} passed)`),
    onlyInLab: lab.suites.filter(x => !r.suites.includes(x)),
    sameSkippedSuites: JSON.stringify(r.skippedSuites) === JSON.stringify(lab.skippedSuites),
    sameSkippedTests: JSON.stringify(r.skippedTests) === JSON.stringify(lab.skippedTests),
    skippedTests: r.skippedTests.length,
    suitesWithDifferentPassedCounts: changed,
  }));
}
