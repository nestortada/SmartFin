// C3A r6: initialization of the installed SQLite driver for the harness's DIRECT driver opens
// (phasec3a-driver-open-existing). Harness only; production, the driver and its patch are unchanged.
//
// Production (src/database/sqliteDatabase.ts) calls the driver's own enablePromise(true) once per process, before its first
// open. In react-native-sqlite-storage 6.0.1 that is a process-wide prototype switch (sqlite.js createPromiseRuntime): it
// wraps the CURRENT prototype functions (SQLitePlugin, SQLitePluginTransaction and SQLiteFactory.openDatabase), so a second
// enablePromise(true) wraps them twice, and enablePromise(false) (createCallbackRuntime) restores the originals captured
// when sqlite.js loaded.
//
// r5 defect: the campaign's first record opened the driver directly before any production open, i.e. in the callback
// runtime. executeSql() and close() then return undefined: `await created.executeSql(...)` did not wait, the CREATE
// transaction was still in progress, and close() took lib/sqlite.core.js's "transaction is in progress" branch and called
// its missing error callback (TypeError: undefined is not a function, lib/sqlite.core.js:302).
//
// Contract of this module:
// - withPromiseRuntime(section): if nothing switched the driver yet in this process, calls enablePromise(true) BEFORE the
//   section's first open, and restores the callback runtime it installed when the section ends (also on failure), so the
//   later production enablePromise(true) wraps the originals exactly once, as in production. A runtime switched by anyone
//   else (production) is used as is and never touched.
// - open(): refuses any direct open while the driver is not in its promise runtime (never callback and promise mixed).
// - Nothing is caught: a refused open, a failed statement or a failed close() reaches the caller unchanged.
// The runtime is read ONLY through the driver object the caller passes (the same module instance production imports). No
// driver file is required here: the synthetic workspace maps the bare package name to vendor/sqlite, and a subpath require
// would load a second, unrelated copy of lib/sqlite.core.js.
export function createDriverRuntime(driver) {
  const factory = Object.getPrototypeOf(driver);
  // Captured when the harness module loads, before any production open (production only switches the runtime inside
  // openSmartFinDatabase): the callback-runtime SQLiteFactory.prototype.openDatabase, which enablePromise(true) replaces.
  const callbackOpen = factory.openDatabase;
  const events = [];
  let section = null;
  let pluginPrototype = null; // SQLitePlugin.prototype, learnt from the first connection this module opens

  const mode = () => {
    if (typeof callbackOpen !== 'function') return 'unknown';
    return factory.openDatabase === callbackOpen ? 'callback' : 'promise';
  };

  function open(name, extra = {}) {
    if (mode() !== 'promise') return Promise.reject(Error('Direct driver open outside the promise runtime (' + mode() + '): ' + name));
    events.push('open:' + name);
    return new Promise((resolve, reject) => {
      const provisional = driver.openDatabase({name, location: 'default', ...extra}, database => {
        pluginPrototype = Object.getPrototypeOf(database);
        resolve(database);
      }, reject);
      Promise.resolve(provisional).catch(reject);
    });
  }

  /** Names the driver JS layer still holds as open (lib/sqlite.core.js SQLitePlugin.prototype.openDBs). */
  const openConnections = () => (pluginPrototype ? Object.keys(pluginPrototype.openDBs) : []);

  async function withPromiseRuntime(body) {
    if (section) throw Error('Nested driver runtime section: ' + section);
    const initial = mode();
    if (initial === 'unknown') throw Error('Driver runtime state unknown when the harness loaded');
    const enabledHere = initial === 'callback';
    if (enabledHere) {
      driver.enablePromise(true);
      events.push('enablePromise(true)');
    } else {
      events.push('promise-runtime-present');
    }
    if (mode() !== 'promise') throw Error('enablePromise(true) did not install the promise runtime');
    section = enabledHere ? 'owned' : 'shared';
    try {
      return await body(open);
    } finally {
      section = null;
      if (enabledHere) {
        driver.enablePromise(false);
        events.push('enablePromise(false)');
        if (mode() !== 'callback') throw Error('The callback runtime installed before the section was not restored');
      }
    }
  }

  return {open, withPromiseRuntime, mode, openConnections, events};
}
