// Applies the PROPOSED realSQLite change to a temporary tree only (never the repository).
// Statements still execute at call time (same order, errors still thrown to the caller); only the success callback is
// deferred and invoked from an iterative loop before COMMIT, so a callback-chained program no longer nests one stack
// level per statement (the real react-native-sqlite-storage driver never invokes callbacks re-entrantly).
const fs = require('fs');
const file = process.argv[2];
let s = fs.readFileSync(file, 'utf8');
const steps = [
  [`    transaction: async (operation: (tx: object) => void) => {
      let active = false;
      const tx = {`,
   `    transaction: async (operation: (tx: object) => void) => {
      let active = false;
      // Statements run at call time (same order; failures still reach the caller), but success callbacks are queued and
      // drained iteratively: chained programs must not grow the JS stack per statement (the driver never re-enters).
      const pending: Array<() => void> = [];
      const tx = {`],
  [`          const result = query(sql, values);
          callback?.(tx, result);
        },`,
   `          const result = query(sql, values);
          if (callback) pending.push(() => callback(tx, result));
        },`],
  [`        operation(tx);
        run('COMMIT;'`,
   `        operation(tx);
        for (let index = 0; index < pending.length; index += 1) pending[index]!();
        run('COMMIT;'`],
];
for (const [a, b] of steps) {
  const n = s.split(a).length - 1;
  if (n !== 1) throw Error('anchor found ' + n + ': ' + a.slice(0, 60));
  s = s.replace(a, b);
}
fs.writeFileSync(file, s);
console.log('prototype applied');
