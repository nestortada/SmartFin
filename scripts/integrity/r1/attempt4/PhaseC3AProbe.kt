package com.smartfin

// C3A instrumental probes. SYNTHETIC APK ONLY (com.smartfin.snapshot5b2.tests, release, database phase5b2_synthetic.db).
// Exercises the REAL SmartFinDatabaseLocation / withDatabase / Worker / receiver code of C3A on the device, inside the
// synthetic package's own private directories. It never touches com.smartfin, never opens a path outside this app's
// dataDir and only deletes files it owns: the resolver metadata, the restore journal marker and the synthetic database
// names (phase5b2_synthetic.db*, smartfin-<uuid>.db*, c3a-*.db*). Resets refuse while the JS connection is bound.

import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.system.Os
import android.util.AtomicFile
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkInfo
import androidx.work.WorkManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/**
 * C3A r4: identity of the current Android process, created in Application.onCreate (the synthetic MainApplication calls
 * onApplicationCreate before React Native loads). A new process gets a new nonce; restarting JS modules does not.
 */
object PhaseC3AProcess {
  @Volatile var nonce: String? = null
  @Volatile var applicationCreatedAtMs: Long = 0
  fun onApplicationCreate() = synchronized(this) {
    if (nonce == null) { nonce = UUID.randomUUID().toString(); applicationCreatedAtMs = System.currentTimeMillis() }
  }
}

class PhaseC3APackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(PhaseC3AControl(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class PhaseC3AControl(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val executor = Executors.newSingleThreadExecutor()
  private val name = SmartFinDatabaseLocation.LEGACY_FILE
  private val owned = Regex("(phase5b2_synthetic\\.db|smartfin-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.db|c3a-[a-z0-9-]+\\.db)(-wal|-shm|-journal)?")
  override fun getName() = "PhaseC3AControl"

  private fun guard() {
    check(context.packageName == "com.smartfin.snapshot5b2.tests" && !BuildConfig.DEBUG) { "Synthetic release package required" }
    check(name == "phase5b2_synthetic.db") { "Synthetic database name required" }
    check(directory().canonicalPath.startsWith(context.dataDir.canonicalPath + "/")) { "Database outside the synthetic dataDir" }
    check(!File("/data/user/0/com.smartfin/databases/smartfin.db").canRead()) { "Production database readable" }
  }
  private fun run(promise: Promise, block: () -> Any?) = executor.execute {
    try { guard(); promise.resolve(block()) } catch (error: Exception) { promise.reject("PHASE_C3A", error.toString(), error) }
  }

  // ─── Files of this synthetic package only ──────────────────────────────────
  private fun directory(): File = context.getDatabasePath(name).parentFile ?: throw IllegalStateException("No database directory")
  private fun metadata() = File(context.noBackupFilesDir, "smartfin-database-location.json")
  private fun journal() = File(context.noBackupFilesDir, "smartfin-restore-journal.json")
  private fun legacy() = File(directory(), name)
  private fun generationFile(id: String) = File(directory(), "smartfin-$id.db")
  private fun identity(file: File): String = Os.stat(file.path).let { "${it.st_dev}:${it.st_ino}" }
  private fun sha(file: File): String? {
    if (!file.isFile) return null
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input -> val buffer = ByteArray(65536); while (true) { val n = input.read(buffer); if (n < 0) break; digest.update(buffer, 0, n) } }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }
  private fun listing(): JSONArray = JSONArray((directory().list() ?: arrayOf()).sorted())
  /** Database files without SQLite side files (-journal/-wal/-shm), which an ordinary open may create or keep. */
  private fun mainFiles(): String = JSONArray((directory().list() ?: arrayOf()).filter { !Regex(".*-(journal|wal|shm)").matches(it) }.sorted()).toString()
  /**
   * C3A r3: diagnostic copy of the resolver metadata for the evidence, read only (never repaired or rewritten). A text that
   * is not a JSON object (malformed, truncated, empty, another JSON type) is recorded as data with parseFailed=true and
   * its exact text. Only org.json.JSONException is caught: file, permission and every other error still fail the case.
   */
  private fun metadataJson(): JSONObject? {
    if (!metadata().isFile) return null
    val text = metadata().readText()
    return try {
      JSONObject(text)
    } catch (error: org.json.JSONException) {
      JSONObject().put("diagnostic", "metadataParseFailed").put("parseFailed", true)
        .put("parseError", error.message ?: "").put("unparsedText", text)
    }
  }
  private fun parseFailedWith(record: JSONObject, text: String): Boolean {
    val metadata = record.optJSONObject("metadata") ?: return false
    return metadata.optBoolean("parseFailed", false) && metadata.optString("unparsedText", "\u0000") == text
  }
  private fun recoveryRequired(record: JSONObject) = record.getJSONObject("observed").optBoolean("recoveryRequired", false)
  private fun writeMetadata(text: String) {
    val file = AtomicFile(metadata()); val stream = file.startWrite()
    try { stream.write(text.toByteArray(Charsets.UTF_8)); file.finishWrite(stream) } catch (error: Exception) { file.failWrite(stream); throw error }
  }
  private fun reset() {
    check(SmartFinDatabaseLocation.openJsBinding() == null) { "JS connection still bound" }
    AtomicFile(metadata()).delete()
    check(!journal().exists() || journal().delete())
    for (entry in directory().list() ?: arrayOf())
      if (owned.matches(entry)) check(File(directory(), entry).delete()) { "Cannot reset $entry" }
    check(!metadata().exists() && !journal().exists() && (directory().list() ?: arrayOf()).none { owned.matches(it) })
  }
  /** A small synthetic SQLite database created natively (never the app schema, never personal data). */
  private fun createDatabase(file: File, rows: Int = 3): String {
    directory().mkdirs()
    SQLiteDatabase.openOrCreateDatabase(file, null).use { db ->
      // Minimum SmartFin structure (C3A r2 content check) plus a synthetic table; never real financial data.
      for (table in listOf("accounts", "categories", "transactions")) db.execSQL("CREATE TABLE IF NOT EXISTS $table(id TEXT PRIMARY KEY)")
      db.execSQL("CREATE TABLE IF NOT EXISTS synthetic_c3a(id INTEGER PRIMARY KEY, amount INTEGER NOT NULL)")
      for (i in 1..rows) db.execSQL("INSERT INTO synthetic_c3a(amount) VALUES (?)", arrayOf<Any>(i * 1000))
    }
    return sha(file)!!
  }
  /** A SQLite database WITHOUT the SmartFin structure. */
  private fun foreignDatabase(file: File) {
    directory().mkdirs()
    SQLiteDatabase.openOrCreateDatabase(file, null).use { it.execSQL("CREATE TABLE notes(id INTEGER PRIMARY KEY, body TEXT)") }
  }
  private fun emptyFile(file: File) { directory().mkdirs(); file.writeBytes(ByteArray(0)) }
  private fun textFile(file: File) { directory().mkdirs(); file.writeText("not a database, synthetic text") }
  private fun meta(fileName: String = name, status: String = "active", identity: String? = null, format: Any = 1,
                   generationId: String = UUID.randomUUID().toString(), omit: String? = null): String {
    val active = JSONObject().put("generationId", generationId).put("fileName", fileName).put("status", status)
      .put("origin", "legacyAdoption").put("fileIdentity", identity ?: JSONObject.NULL).put("recordedAt", "2026-11-07T00:00:00.000Z")
    val value = JSONObject().put("formatVersion", format).put("installationId", UUID.randomUUID().toString())
      .put("datasetId", UUID.randomUUID().toString()).put("locationEpoch", 1).put("activeGeneration", active)
    if (omit != null) { value.remove(omit); active.remove(omit) }
    return value.toString()
  }
  private fun outcome(policy: SmartFinDatabaseLocation.Policy): JSONObject = try {
    val active = SmartFinDatabaseLocation.resolve(context, policy)
    JSONObject().put("result", "active").put("fileName", active.fileName).put("generationId", active.generationId)
      .put("freshInstall", active.freshInstall).put("fileIdentity", active.fileIdentity ?: JSONObject.NULL)
  } catch (error: SmartFinDatabaseLocation.Unavailable) {
    JSONObject().put("result", "unavailable").put("code", error.code).put("retryable", error.retryable).put("recoveryRequired", error.recoveryRequired)
  } catch (error: Exception) {
    JSONObject().put("result", "error").put("type", error.javaClass.name).put("message", error.message ?: "")
  }
  private fun label(value: JSONObject) = if (value.getString("result") == "unavailable") value.getString("code") else value.getString("result")
  private fun summary(cases: JSONArray): String =
    JSONObject().put("cases", cases).put("passed", (0 until cases.length()).all { cases.getJSONObject(it).getBoolean("passed") }).toString()

  /**
   * One case: reset, arrange, resolve with [policy], then compare the observed code, whether the metadata was written,
   * that no database file was created or removed by the resolver and that every database byte is unchanged.
   */
  private fun case(results: JSONArray, caseName: String, expected: String, expectWrite: Boolean,
                   policy: SmartFinDatabaseLocation.Policy, arrange: () -> Unit, extra: (JSONObject) -> Boolean = { true }) {
    reset(); arrange()
    val filesBefore = listing().toString(); val metaBefore = sha(metadata()); val dbBefore = sha(legacy())
    val observed = outcome(policy)
    val written = sha(metadata()) != metaBefore
    val record = JSONObject().put("name", caseName).put("policy", policy.name).put("expected", expected).put("observed", observed)
      .put("metadataWritten", written).put("filesBefore", JSONArray(filesBefore)).put("filesAfter", listing())
      .put("databaseUnchanged", dbBefore == sha(legacy())).put("metadata", metadataJson() ?: JSONObject.NULL)
    val extraPassed = try { extra(record) } catch (error: Exception) { record.put("extraError", error.toString()); false }
    record.put("passed", label(observed) == expected && written == expectWrite && filesBefore == listing().toString() &&
      dbBefore == sha(legacy()) && extraPassed)
    results.put(record)
  }

  // ─── A/B/C: decision table conformance (same cases as __tests__/helpers/c3a/locationModel.ts) ──────────────
  @ReactMethod fun resolverMatrix(promise: Promise) = run(promise) {
    val owner = SmartFinDatabaseLocation.Policy.RECOVERY_OWNER
    val native = SmartFinDatabaseLocation.Policy.NO_RECOVERY
    val r = JSONArray()
    case(r, "fresh-owner-initializes-metadata-only", "active", true, owner, {}) {
      it.getJSONObject("observed").getBoolean("freshInstall") &&
        it.getJSONObject("metadata").getJSONObject("activeGeneration").getString("status") == "initializing"
    }
    case(r, "fresh-native-never-initializes", "NOT_INITIALIZED", false, native, {})
    var initializing = ""
    case(r, "fresh-resume-same-generation", "active", false, owner, {
      initializing = SmartFinDatabaseLocation.resolve(context, owner).generationId
    }) { it.getJSONObject("observed").getString("generationId") == initializing && it.getJSONObject("observed").getBoolean("freshInstall") }
    case(r, "initializing-native-refused", "NOT_INITIALIZED", false, native, { SmartFinDatabaseLocation.resolve(context, owner) })
    var adoptedSha = ""
    case(r, "legacy-adoption-owner", "active", true, owner, { adoptedSha = createDatabase(legacy()) }) {
      val active = it.getJSONObject("metadata").getJSONObject("activeGeneration")
      active.getString("origin") == "legacyAdoption" && active.getString("status") == "active" &&
        active.getString("fileIdentity") == identity(legacy()) && sha(legacy()) == adoptedSha &&
        !it.getJSONObject("observed").getBoolean("freshInstall")
    }
    case(r, "legacy-adoption-native-before-js", "active", true, native, { createDatabase(legacy()) })
    var adopted = ""
    case(r, "adoption-repeated-without-writes", "active", false, native, {
      createDatabase(legacy()); adopted = SmartFinDatabaseLocation.resolve(context, owner).generationId
      repeat(3) { SmartFinDatabaseLocation.resolve(context, owner); SmartFinDatabaseLocation.resolve(context, native) }
    }) { it.getJSONObject("observed").getString("generationId") == adopted }
    for (policy in listOf(owner, native)) {
      val p = policy.name
      case(r, "metadata-corrupt-$p", "METADATA_CORRUPT", false, policy, { createDatabase(legacy()); writeMetadata("{not json") }) {
        parseFailedWith(it, "{not json") && recoveryRequired(it)
      }
      // C3A r3: the typed refusal is kept and the corrupt text is recorded as diagnostic data, for every unparsable shape.
      for ((shape, text) in listOf("truncated" to "{\"formatVersion\":1,\"installationId\":\"", "empty" to "", "array" to "[1,2]",
          "json-null" to "null", "json-string" to "\"metadata\"", "json-number" to "1")) {
        case(r, "metadata-unparsable-$shape-$p", "METADATA_CORRUPT", false, policy, { createDatabase(legacy()); writeMetadata(text) }) {
          parseFailedWith(it, text) && recoveryRequired(it)
        }
      }
      // The matrix continues after an expected refusal: a valid legacy database adopts normally in its own clean state.
      case(r, "after-corrupt-valid-adoption-$p", "active", true, policy, { createDatabase(legacy()) }) {
        val metadata = it.getJSONObject("metadata")
        !metadata.has("parseFailed") && metadata.getJSONObject("activeGeneration").getString("origin") == "legacyAdoption"
      }
      case(r, "metadata-future-format-$p", "METADATA_UNSUPPORTED", false, policy, {
        createDatabase(legacy()); writeMetadata(meta(format = 2, identity = identity(legacy())))
      }) { !it.getJSONObject("metadata").has("parseFailed") && it.getJSONObject("metadata").getInt("formatVersion") == 2 && recoveryRequired(it) }
      case(r, "metadata-incomplete-$p", "METADATA_INVALID", false, policy, {
        createDatabase(legacy()); writeMetadata(meta(identity = identity(legacy()), omit = "datasetId"))
      })
      case(r, "metadata-without-active-generation-$p", "METADATA_INVALID", false, policy, {
        createDatabase(legacy()); writeMetadata(JSONObject(meta()).apply { remove("activeGeneration") }.toString())
      })
      case(r, "metadata-active-without-identity-$p", "METADATA_INVALID", false, policy, { createDatabase(legacy()); writeMetadata(meta(identity = null)) })
      case(r, "generation-with-path-$p", "GENERATION_UNRECOGNIZED", false, policy, {
        createDatabase(legacy()); writeMetadata(meta(fileName = "../$name", identity = "1:1"))
      })
      case(r, "generation-unknown-name-$p", "GENERATION_UNRECOGNIZED", false, policy, {
        createDatabase(legacy()); writeMetadata(meta(fileName = "smartfin.db", identity = "1:1"))
      })
      case(r, "registered-database-lost-$p", "DATABASE_LOST", false, policy, { writeMetadata(meta(identity = "1:1")) })
      case(r, "registered-generation-lost-$p", "DATABASE_LOST", false, policy, {
        writeMetadata(meta(fileName = "smartfin-${UUID.randomUUID()}.db", identity = "1:1"))
      })
      case(r, "recorded-identity-differs-$p", "FILE_IDENTITY_MISMATCH", false, policy, {
        createDatabase(legacy()); writeMetadata(meta(identity = "0:0"))
      })
      case(r, "pointer-lost-$p", "POINTER_LOST", false, policy, {
        createDatabase(legacy()); generationFile(UUID.randomUUID().toString()).writeBytes(ByteArray(0))
      })
      case(r, "restore-journal-with-adopted-database-$p", "RESTORE_PENDING", false, policy, {
        createDatabase(legacy()); SmartFinDatabaseLocation.resolve(context, native); journal().writeText("{}")
      }) { it.getJSONObject("observed").getBoolean("retryable") }
    }
    case(r, "restore-journal-blocks-fresh-installation", "RESTORE_PENDING", false, owner, { journal().writeText("{}") })
    // C3A r2 (D-1): content of the legacy or registered file.
    for (policy in listOf(owner, native)) {
      val p = policy.name
      case(r, "legacy-empty-not-adopted-$p", "DATABASE_EMPTY", false, policy, { emptyFile(legacy()) }) { legacy().length() == 0L }
      case(r, "legacy-not-sqlite-not-adopted-$p", "DATABASE_INVALID", false, policy, { textFile(legacy()) })
      case(r, "legacy-foreign-schema-not-adopted-$p", "SCHEMA_UNRECOGNIZED", false, policy, { foreignDatabase(legacy()) })
      case(r, "registered-empty-refused-$p", "DATABASE_EMPTY", false, policy, { emptyFile(legacy()); writeMetadata(meta(identity = identity(legacy()))) })
      case(r, "registered-foreign-schema-refused-$p", "SCHEMA_UNRECOGNIZED", false, policy, { foreignDatabase(legacy()); writeMetadata(meta(identity = identity(legacy()))) })
    }
    // C3A r2 (D-4): only the JSON integer 1 (raw metadata text, no implicit conversion).
    for ((kind, literal) in listOf("string" to "\"1\"", "fraction" to "1.5", "one-point-zero" to "1.0", "boolean" to "true",
        "null" to "null", "long" to "4294967297", "future" to "2", "negative" to "-1", "object" to "{}")) {
      case(r, "format-version-$kind-refused", "METADATA_UNSUPPORTED", false, native, {
        createDatabase(legacy())
        writeMetadata(meta(identity = identity(legacy())).replace("\"formatVersion\":1", "\"formatVersion\":$literal"))
      })
    }
    reset()
    summary(r)
  }

  // ─── B: fresh installation confirmation (JS calls it after schema, migrations and checks) ─────────────────
  @ReactMethod fun confirmationMatrix(promise: Promise) = run(promise) {
    val r = JSONArray()
    reset()
    val fresh = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.RECOVERY_OWNER)
    val missing = runCatching { SmartFinDatabaseLocation.confirmFreshInstall(context, fresh.generationId) }
    val stillInitializing = metadataJson()!!.getJSONObject("activeGeneration").getString("status") == "initializing"
    r.put(JSONObject().put("name", "confirm-refused-without-file").put("passed", missing.isFailure && stillInitializing && listing().length() == 0))
    createDatabase(legacy())
    val wrong = runCatching { SmartFinDatabaseLocation.confirmFreshInstall(context, UUID.randomUUID().toString()) }
    r.put(JSONObject().put("name", "confirm-refused-for-other-generation").put("passed", wrong.isFailure &&
      metadataJson()!!.getJSONObject("activeGeneration").getString("status") == "initializing"))
    SmartFinDatabaseLocation.confirmFreshInstall(context, fresh.generationId)
    val active = metadataJson()!!.getJSONObject("activeGeneration")
    val confirmedSha = sha(metadata())
    SmartFinDatabaseLocation.confirmFreshInstall(context, fresh.generationId)
    r.put(JSONObject().put("name", "confirm-activates-with-file-identity").put("metadata", active).put("passed",
      active.getString("status") == "active" && active.getString("fileIdentity") == identity(legacy()) &&
        active.getString("generationId") == fresh.generationId && sha(metadata()) == confirmedSha))
    val again = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY)
    r.put(JSONObject().put("name", "native-opens-confirmed-generation").put("passed", again.generationId == fresh.generationId && !again.freshInstall))
    reset()
    summary(r)
  }

  // ─── F: physical identity (st_dev:st_ino) under ordinary operations and real replacements ────────────────
  @ReactMethod fun identityMatrix(promise: Promise) = run(promise) {
    val r = JSONArray()
    val native = SmartFinDatabaseLocation.Policy.NO_RECOVERY
    fun adopt(): String { reset(); createDatabase(legacy()); return SmartFinDatabaseLocation.resolve(context, native).generationId }
    fun same(caseName: String, generation: String, operation: () -> Unit) {
      val before = identity(legacy()); operation()
      val observed = outcome(native)
      r.put(JSONObject().put("name", caseName).put("identityBefore", before).put("identityAfter", identity(legacy())).put("observed", observed)
        .put("passed", label(observed) == "active" && observed.getString("generationId") == generation && before == identity(legacy())))
    }
    same("ordinary-writes", adopt()) {
      SQLiteDatabase.openDatabase(legacy().path, null, SQLiteDatabase.OPEN_READWRITE).use { db ->
        db.beginTransaction()
        try { repeat(200) { db.execSQL("INSERT INTO synthetic_c3a(amount) VALUES (7)") }; db.setTransactionSuccessful() } finally { db.endTransaction() }
      }
    }
    same("wal-writes-and-truncate-checkpoint", adopt()) {
      SQLiteDatabase.openDatabase(legacy().path, null, SQLiteDatabase.OPEN_READWRITE).use { db ->
        check(db.enableWriteAheadLogging()) { "WAL unavailable" }
        repeat(50) { db.execSQL("INSERT INTO synthetic_c3a(amount) VALUES (9)") }
        // Resolution while the WAL connection is still open must also succeed.
        check(label(outcome(native)) == "active") { "Resolution failed while the WAL connection was open" }
        db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE)", null).use { check(it.moveToFirst()) }
      }
    }
    same("vacuum", adopt()) { SQLiteDatabase.openDatabase(legacy().path, null, SQLiteDatabase.OPEN_READWRITE).use { it.execSQL("VACUUM") } }
    same("close-and-reopen", adopt()) {
      repeat(5) {
        SQLiteDatabase.openDatabase(legacy().path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
          db.rawQuery("SELECT count(*) FROM synthetic_c3a", null).use { cursor -> check(cursor.moveToFirst()) }
        }
      }
    }
    // Real replacement: another file renamed over the registered one.
    adopt()
    val replacedBefore = identity(legacy())
    val replacement = File(directory(), "c3a-replacement.db"); createDatabase(replacement)
    check(replacement.renameTo(legacy())) { "Rename failed" }
    val replaced = outcome(native)
    r.put(JSONObject().put("name", "rename-replacement-detected").put("identityBefore", replacedBefore).put("identityAfter", identity(legacy()))
      .put("observed", replaced).put("passed", label(replaced) == "FILE_IDENTITY_MISMATCH"))
    // Deleted and recreated with the same name: detected only if the file system does not reuse the inode number.
    adopt()
    val deletedBefore = identity(legacy())
    for (entry in directory().list() ?: arrayOf()) if (entry.startsWith(name)) check(File(directory(), entry).delete())
    createDatabase(legacy(), 1)
    val recreated = outcome(native)
    val reused = deletedBefore == identity(legacy())
    // With the SmartFin structure and a reused inode, st_dev:st_ino cannot tell the files apart (documented limit, D-3/C3B):
    // the case records it as evidence instead of hiding it.
    r.put(JSONObject().put("name", "delete-and-recreate-valid-structure").put("identityBefore", deletedBefore).put("identityAfter", identity(legacy()))
      .put("inodeReused", reused).put("limitationObserved", reused && label(recreated) == "active").put("observed", recreated)
      .put("passed", label(recreated) == "FILE_IDENTITY_MISMATCH" || reused))
    // An accidentally recreated EMPTY file is never accepted, whatever the inode.
    adopt()
    for (entry in directory().list() ?: arrayOf()) if (entry.startsWith(name)) check(File(directory(), entry).delete())
    emptyFile(legacy())
    val emptied = outcome(native)
    r.put(JSONObject().put("name", "delete-and-recreate-empty-never-accepted").put("observed", emptied)
      .put("passed", label(emptied) == "FILE_IDENTITY_MISMATCH" || label(emptied) == "DATABASE_EMPTY"))
    // Corrupt pages behind a valid header: refused and the file is KEPT (no default handler deletion).
    adopt()
    val bytes = legacy().readBytes()
    for (i in 100 until minOf(bytes.size, 4096)) bytes[i] = 0x5A
    legacy().writeBytes(bytes)
    val corruptSha = sha(legacy())
    val corrupt = outcome(native)
    r.put(JSONObject().put("name", "corrupt-file-refused-and-kept").put("observed", corrupt)
      .put("passed", label(corrupt) in listOf("DATABASE_INVALID", "SCHEMA_UNRECOGNIZED") && sha(legacy()) == corruptSha))
    // Known limitation (observation): rewriting the bytes in place keeps the inode, so st_dev:st_ino cannot see it.
    adopt()
    val other = File(directory(), "c3a-other.db"); createDatabase(other, 9)
    legacy().outputStream().use { output -> other.inputStream().use { it.copyTo(output) } }
    check(other.delete())
    r.put(JSONObject().put("name", "observation-in-place-overwrite-not-detected").put("observationOnly", true).put("passed", true)
      .put("observed", outcome(native)))
    reset()
    summary(r)
  }

  // ─── C3A r2: verification of the file the driver opened (before any schema statement) ─────────────────
  @ReactMethod fun verifyOpenedMatrix(promise: Promise) = run(promise) {
    val r = JSONArray()
    fun verify(generation: String): String = try { SmartFinDatabaseLocation.verifyOpened(context, generation); "verified" }
      catch (error: SmartFinDatabaseLocation.Unavailable) { error.code }
    reset(); createDatabase(legacy())
    var generation = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY).generationId
    r.put(JSONObject().put("name", "verified-same-file").put("passed", verify(generation) == "verified"))
    r.put(JSONObject().put("name", "other-generation-refused").put("passed", verify(UUID.randomUUID().toString()) == "GENERATION_CHANGED"))
    val replacement = File(directory(), "c3a-replacement.db"); createDatabase(replacement)
    check(replacement.renameTo(legacy()))
    r.put(JSONObject().put("name", "replaced-after-resolution-refused").put("passed", verify(generation) == "FILE_IDENTITY_MISMATCH"))
    reset(); createDatabase(legacy())
    generation = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY).generationId
    for (entry in directory().list() ?: arrayOf()) if (entry.startsWith(name)) check(File(directory(), entry).delete())
    r.put(JSONObject().put("name", "deleted-after-resolution-refused").put("passed", verify(generation) == "DATABASE_LOST" && !legacy().exists()))
    reset()
    val fresh = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.RECOVERY_OWNER).generationId
    r.put(JSONObject().put("name", "fresh-without-file-refused").put("passed", verify(fresh) == "DATABASE_LOST"))
    createDatabase(legacy())
    r.put(JSONObject().put("name", "fresh-with-created-file-verified").put("passed", verify(fresh) == "verified"))
    reset()
    summary(r)
  }

  // ─── C3A r5 (D-5): classification of a driver open failure for ONE attempt (real Kotlin, real files) ─────────
  // Same cases as classifyOpenFailure in __tests__/helpers/c3a/locationModel.ts. Every case: the expected code, metadata
  // unchanged, no database file created, and the attempt's binding and record released (others untouched).
  @ReactMethod fun classificationMatrix(promise: Promise) = run(promise) {
    val r = JSONArray()
    val bound = mutableSetOf<String>()
    fun attempt(): Pair<String, String> {
      val answer = JSONObject(asOwner { owner -> SmartFinDatabaseLocation.resolveForJs(context, owner) })
      check(answer.getString("status") == "open" || answer.getString("status") == "create") { "Resolution refused: $answer" }
      bound += answer.getString("generationId")
      return answer.getString("attemptId") to answer.getString("generationId")
    }
    fun classify(id: String) = SmartFinDatabaseLocation.classifyOpenFailure(context, id)
    fun sidecars() { for (entry in directory().list() ?: arrayOf()) if (entry.startsWith("$name-")) check(File(directory(), entry).delete()) }
    fun releaseAll() { for (generation in bound) SmartFinDatabaseLocation.releaseJsBinding(generation); bound.clear() }
    fun case(caseName: String, expected: String, arrange: () -> Unit, mutate: (File) -> Unit,
             extra: (SmartFinDatabaseLocation.Unavailable) -> Boolean = { true }) {
      releaseAll(); reset(); arrange()
      val id = attempt().first
      mutate(legacy())
      val metaBefore = sha(metadata()); val filesBefore = listing().toString()
      val observed = classify(id)
      val record = JSONObject().put("name", caseName).put("expected", expected).put("observed", observed.code)
        .put("retryable", observed.retryable).put("recoveryRequired", observed.recoveryRequired)
        .put("metadataUnchanged", sha(metadata()) == metaBefore).put("filesBefore", JSONArray(filesBefore)).put("filesAfter", listing())
        .put("pendingAttempts", SmartFinDatabaseLocation.pendingOpenAttempts())
        .put("jsBinding", SmartFinDatabaseLocation.openJsBinding() ?: JSONObject.NULL)
      val extraPassed = try { extra(observed) } catch (error: Exception) { record.put("extraError", error.toString()); false }
      record.put("passed", observed.code == expected && observed.recoveryRequired && sha(metadata()) == metaBefore &&
        filesBefore == listing().toString() && SmartFinDatabaseLocation.pendingOpenAttempts() == 0 &&
        SmartFinDatabaseLocation.openJsBinding() == null && extraPassed)
      r.put(record)
    }
    val adopted = { createDatabase(legacy()); Unit }
    case("registered-file-deleted-is-lost", "DATABASE_LOST", adopted, { file -> check(file.delete()); sidecars() }) { !legacy().exists() }
    case("registered-file-replaced-is-identity-mismatch", "FILE_IDENTITY_MISMATCH", adopted, { file ->
      val other = File(directory(), "c3a-replacement.db"); createDatabase(other); check(other.renameTo(file)) })
    var identityBefore = ""
    case("registered-file-overwritten-in-place-is-invalid", "DATABASE_INVALID", adopted, { file ->
      identityBefore = identity(file); java.io.FileOutputStream(file, false).use { it.write("synthetic, not SQLite".toByteArray()) }
    }) { identity(legacy()) == identityBefore && legacy().readText() == "synthetic, not SQLite" }
    case("registered-file-truncated-in-place-is-empty", "DATABASE_EMPTY", adopted, { file -> java.io.FileOutputStream(file, false).close() })
    case("registered-file-without-permission-is-access-denied", "DATABASE_ACCESS_DENIED", adopted, { file -> Os.chmod(file.path, 0) }) {
      Os.chmod(legacy().path, 384); legacy().canRead() // 0600 restored before the next reset
    }
    case("intact-file-is-open-failed-not-lost", "DATABASE_OPEN_FAILED", adopted, { _ -> })
    case("generation-changed-after-resolution", "GENERATION_CHANGED", adopted, { file -> writeMetadata(meta(identity = identity(file))) })
    case("restore-journal-after-resolution", "RESTORE_PENDING", adopted, { _ -> journal().writeText("{}") }) { it.retryable }
    case("fresh-installation-is-open-failed-never-lost", "DATABASE_OPEN_FAILED", { }, { _ -> })
    // Consumed on read, unknown ids, isolation between attempts, release and the bound.
    releaseAll(); reset(); createDatabase(legacy())
    val a = attempt().first
    val (b, generationB) = attempt()
    val first = classify(a).code
    r.put(JSONObject().put("name", "other-attempt-keeps-binding-and-record").put("passed", first == "DATABASE_OPEN_FAILED" &&
      SmartFinDatabaseLocation.openJsBinding() == generationB && SmartFinDatabaseLocation.pendingOpenAttempts() == 1))
    r.put(JSONObject().put("name", "classification-consumed-on-read").put("passed", classify(a).code == "OPEN_ATTEMPT_UNKNOWN"))
    r.put(JSONObject().put("name", "unknown-attempt-never-lost").put("passed", classify(UUID.randomUUID().toString()).code == "OPEN_ATTEMPT_UNKNOWN"))
    SmartFinDatabaseLocation.releaseJsBinding(generationB)
    r.put(JSONObject().put("name", "release-drops-binding-and-records").put("passed",
      SmartFinDatabaseLocation.openJsBinding() == null && SmartFinDatabaseLocation.pendingOpenAttempts() == 0 && classify(b).code == "OPEN_ATTEMPT_UNKNOWN"))
    val ids = (0..SmartFinDatabaseLocation.MAX_OPEN_ATTEMPTS).map { attempt().first }
    val kept = SmartFinDatabaseLocation.pendingOpenAttempts()
    check(legacy().delete()); sidecars()
    val evicted = classify(ids[0]).code
    val second = classify(ids[1]).code
    r.put(JSONObject().put("name", "bounded-evicted-attempt-never-lost").put("kept", kept).put("evicted", evicted).put("second", second)
      .put("passed", kept == SmartFinDatabaseLocation.MAX_OPEN_ATTEMPTS && evicted == "OPEN_ATTEMPT_UNKNOWN" && second == "DATABASE_LOST"))
    releaseAll(); reset()
    summary(r)
  }

  // ─── Concurrency: simultaneous resolutions never record two identities ───────────────────────────────────
  @ReactMethod fun concurrencyMatrix(promise: Promise) = run(promise) {
    val r = JSONArray()
    for (kind in listOf("legacy-adoption", "fresh-initialization")) {
      reset()
      val policy = if (kind == "legacy-adoption") { createDatabase(legacy()); SmartFinDatabaseLocation.Policy.NO_RECOVERY }
        else SmartFinDatabaseLocation.Policy.RECOVERY_OWNER
      val pool = Executors.newFixedThreadPool(8)
      val start = CountDownLatch(1)
      val futures = (1..8).map { pool.submit<String> { start.await(); SmartFinDatabaseLocation.resolve(context, policy).generationId } }
      start.countDown()
      val ids = futures.map { it.get(20, TimeUnit.SECONDS) }.toSet()
      pool.shutdown()
      val recorded = metadataJson()!!.getJSONObject("activeGeneration").getString("generationId")
      r.put(JSONObject().put("name", "concurrent-$kind").put("generations", JSONArray(ids.toList()))
        .put("passed", ids.size == 1 && ids.first() == recorded))
    }
    reset()
    summary(r)
  }

  // ─── D: native openers (withDatabase, capture source, receiver, WorkManager) ─────────────────────────────
  private fun waitWork(unique: String, done: (WorkInfo) -> Boolean): WorkInfo? {
    val manager = WorkManager.getInstance(context)
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(45)
    while (System.nanoTime() < deadline) {
      val info = manager.getWorkInfosForUniqueWork(unique).get().firstOrNull()
      if (info != null && done(info)) return info
      Thread.sleep(200)
    }
    return manager.getWorkInfosForUniqueWork(unique).get().firstOrNull()
  }
  @ReactMethod fun nativeOpenersMatrix(promise: Promise) = run(promise) {
    val r = JSONArray()
    fun attempt(caseName: String, expected: String, arrange: () -> Unit) {
      reset(); arrange()
      val filesBefore = mainFiles(); val dbBefore = sha(legacy()); val metaBefore = sha(metadata())
      val observed = try {
        val value = SmartFinSubscriptionRemindersModule.withDatabase(context) { db ->
          db.rawQuery("SELECT count(*) FROM synthetic_c3a", null).use { cursor -> cursor.moveToFirst(); cursor.getInt(0) }
        }
        if (value == null) "null" else "opened"
      } catch (error: SmartFinDatabaseLocation.Unavailable) { error.code } catch (error: Exception) { "error:" + error.javaClass.simpleName }
      r.put(JSONObject().put("name", caseName).put("expected", expected).put("observed", observed).put("filesAfter", listing())
        .put("passed", observed == expected && filesBefore == mainFiles() && dbBefore == sha(legacy()) &&
          (expected == "opened" || metaBefore == sha(metadata()))))
    }
    attempt("withDatabase-fresh-returns-null-and-creates-nothing", "null") {}
    attempt("withDatabase-adopts-existing-and-opens", "opened") { createDatabase(legacy()) }
    attempt("withDatabase-restore-pending-does-not-open", "RESTORE_PENDING") {
      createDatabase(legacy()); SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY); journal().writeText("{}")
    }
    attempt("withDatabase-corrupt-metadata-does-not-open", "METADATA_CORRUPT") { createDatabase(legacy()); writeMetadata("{") }
    attempt("withDatabase-lost-database-creates-nothing", "DATABASE_LOST") { writeMetadata(meta(identity = "1:1")) }
    attempt("withDatabase-replaced-file-does-not-open", "FILE_IDENTITY_MISMATCH") { createDatabase(legacy()); writeMetadata(meta(identity = "0:0")) }
    attempt("withDatabase-empty-registered-does-not-open", "DATABASE_EMPTY") { emptyFile(legacy()); writeMetadata(meta(identity = identity(legacy()))) }
    attempt("withDatabase-foreign-schema-does-not-open", "SCHEMA_UNRECOGNIZED") { foreignDatabase(legacy()); writeMetadata(meta(identity = identity(legacy()))) }
    // Capture source: only the generation JavaScript described.
    reset(); createDatabase(legacy())
    val active = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY)
    val right = runCatching { SmartFinDatabaseLocation.activeFile(context, active.generationId) }
    val wrong = runCatching { SmartFinDatabaseLocation.activeFile(context, UUID.randomUUID().toString()) }
    r.put(JSONObject().put("name", "capture-source-is-described-generation").put("passed", right.getOrNull() == legacy() && wrong.isFailure))
    // enqueueRecovery with a pending journal enqueues nothing.
    reset(); createDatabase(legacy()); SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY); journal().writeText("{}")
    SmartFinSubscriptionRemindersModule.enqueueRecovery(context)
    val manager = WorkManager.getInstance(context)
    val queued = manager.getWorkInfosForUniqueWork(SmartFinSubscriptionRemindersModule.RECOVERY).get()
    r.put(JSONObject().put("name", "enqueueRecovery-with-journal-enqueues-nothing").put("passed", queued.none { !it.state.isFinished }))
    // Alarm receiver with a pending journal: catches, does not open, does not loop.
    Phase5DProbe.finished = CountDownLatch(1)
    val receiverFiles = mainFiles(); val receiverSha = sha(legacy())
    context.sendBroadcast(Intent(context, SmartFinSubscriptionReminderReceiver::class.java)
      .putExtra("id", "subscription-reminder:c3a").putExtra("revision", 1))
    val receiverDone = Phase5DProbe.finished.await(20, TimeUnit.SECONDS)
    val afterReceiver = manager.getWorkInfosForUniqueWork(SmartFinSubscriptionRemindersModule.RECOVERY).get()
    r.put(JSONObject().put("name", "receiver-with-journal-does-not-open-or-enqueue").put("passed", receiverDone &&
      receiverFiles == mainFiles() && receiverSha == sha(legacy()) && afterReceiver.none { !it.state.isFinished }))
    // Worker before JS: RESTORE_PENDING retries (bounded backoff); corrupt metadata fails permanently; neither opens.
    for (kind in listOf("restore-pending-retries", "corrupt-metadata-fails")) {
      reset(); createDatabase(legacy())
      val expected = if (kind.startsWith("restore")) {
        SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY); journal().writeText("{}"); "retry"
      } else { writeMetadata("{"); "failure" }
      val unique = "phasec3a-worker-$kind"; val workerSha = sha(legacy()); val workerFiles = mainFiles()
      manager.enqueueUniqueWork(unique, ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<SmartFinSubscriptionWorker>().build())
      val info = waitWork(unique) {
        if (expected == "retry") it.runAttemptCount >= 1 && it.state == WorkInfo.State.ENQUEUED else it.state.isFinished
      }
      manager.cancelUniqueWork(unique)
      val observed = when {
        info == null -> "absent"
        info.state == WorkInfo.State.FAILED -> "failure"
        info.state == WorkInfo.State.ENQUEUED && info.runAttemptCount >= 1 -> "retry"
        else -> info.state.name
      }
      r.put(JSONObject().put("name", "worker-$kind").put("expected", expected).put("observed", observed)
        .put("passed", observed == expected && workerSha == sha(legacy()) && workerFiles == mainFiles()))
    }
    reset()
    summary(r)
  }

  // ─── Arrangements used by the JS campaigns (refusals, adoption, restart) ─────────────────────────────────
  @ReactMethod fun arrange(kind: String, promise: Promise) = run(promise) {
    when (kind) {
      "reset" -> reset()
      "journal" -> { reset(); createDatabase(legacy()); SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY); journal().writeText("{}") }
      "corrupt" -> { reset(); createDatabase(legacy()); writeMetadata("{not json") }
      "unsupported" -> { reset(); createDatabase(legacy()); writeMetadata(meta(format = 2, identity = identity(legacy()))) }
      "incomplete" -> { reset(); createDatabase(legacy()); writeMetadata(meta(identity = identity(legacy()), omit = "installationId")) }
      "unrecognized" -> { reset(); createDatabase(legacy()); writeMetadata(meta(fileName = "../$name", identity = "1:1")) }
      "lost" -> { reset(); writeMetadata(meta(identity = "1:1")) }
      "identity" -> { reset(); createDatabase(legacy()); writeMetadata(meta(identity = "0:0")) }
      "legacy-empty" -> { reset(); emptyFile(legacy()) }
      "legacy-invalid" -> { reset(); textFile(legacy()) }
      "legacy-foreign" -> { reset(); foreignDatabase(legacy()) }
      "registered-empty" -> { reset(); emptyFile(legacy()); writeMetadata(meta(identity = identity(legacy()))) }
      "registered-foreign" -> { reset(); foreignDatabase(legacy()); writeMetadata(meta(identity = identity(legacy()))) }
      "pointer" -> { reset(); createDatabase(legacy()); generationFile(UUID.randomUUID().toString()).writeBytes(ByteArray(0)) }
      // C3A r5 (D-5): injected by the harness between the JS resolution and the driver open (no reset, same process).
      "race-delete" -> {
        check(legacy().delete()) { "No database to delete" }
        for (entry in directory().list() ?: arrayOf()) if (entry.startsWith("$name-")) check(File(directory(), entry).delete())
      }
      "race-corrupt" -> {
        check(legacy().isFile) { "No database to corrupt" }
        java.io.FileOutputStream(legacy(), false).use { it.write("synthetic C3A r5: not a SQLite database".toByteArray()) }
      }
      // Simulates an installation from before C3A: keeps the app database, removes only the resolver metadata.
      "forget-metadata" -> { check(SmartFinDatabaseLocation.openJsBinding() == null) { "JS connection still bound" }; AtomicFile(metadata()).delete() }
      else -> throw IllegalArgumentException("Unknown arrangement $kind")
    }
    state()
  }
  private fun state(): String = JSONObject().put("files", listing()).put("metadata", metadataJson() ?: JSONObject.NULL)
    .put("journal", journal().exists()).put("databaseSha256", sha(legacy()) ?: JSONObject.NULL)
    .put("identity", if (legacy().isFile) identity(legacy()) else JSONObject.NULL)
    .put("jsBinding", SmartFinDatabaseLocation.openJsBinding() ?: JSONObject.NULL)
    .put("pendingOpenAttempts", SmartFinDatabaseLocation.pendingOpenAttempts())
    .put("fileSizes", JSONObject().apply { for (entry in (directory().list() ?: arrayOf()).sorted()) put(entry, File(directory(), entry).length()) })
    .toString()
  @ReactMethod fun inspect(promise: Promise) = run(promise) { state() }

  // ─── C3A r4: evidence for the two-process adoption ──────────────────────────
  @ReactMethod fun processIdentity(promise: Promise) = run(promise) {
    JSONObject().put("nonce", PhaseC3AProcess.nonce ?: JSONObject.NULL)
      .put("applicationCreatedAtMs", PhaseC3AProcess.applicationCreatedAtMs)
      .put("pid", android.os.Process.myPid())
      .put("processStartElapsedRealtime", android.os.Process.getStartElapsedRealtime())
      .put("elapsedRealtime", android.os.SystemClock.elapsedRealtime())
      .put("bootCount", android.provider.Settings.Global.getInt(context.contentResolver, android.provider.Settings.Global.BOOT_COUNT, -1))
      .toString()
  }
  /** Stage A writes the marker (its process nonce); stage B reads it to prove the app data was not cleared. */
  @ReactMethod fun stageMarker(write: Boolean, promise: Promise) = run(promise) {
    val marker = File(context.filesDir, "phasec3a-stage-marker.json")
    if (write) marker.writeText(JSONObject().put("nonce", PhaseC3AProcess.nonce ?: JSONObject.NULL).toString())
    if (marker.isFile) marker.readText() else JSONObject().put("absent", true).toString()
  }
  /** The host copy of the stage A evidence, pushed by the runner between stages; returned with its SHA-256. */
  @ReactMethod fun readHostEvidence(promise: Promise) = run(promise) {
    val file = File(context.getExternalFilesDir(null), "phasec3a-stageA.json")
    check(file.isFile) { "Host stage A evidence missing" }
    JSONObject().put("sha256", sha(file)).put("text", file.readText()).toString()
  }
  /** Adoption alone (no JS open): proves adopting does not modify the database bytes. */
  @ReactMethod fun adoptOnly(promise: Promise) = run(promise) {
    val before = sha(legacy())
    val active = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY)
    JSONObject().put("before", before ?: JSONObject.NULL).put("after", sha(legacy()) ?: JSONObject.NULL)
      .put("generationId", active.generationId).put("metadata", metadataJson() ?: JSONObject.NULL).toString()
  }
  // ─── C3A r11: hot rollback journal left by a REAL process kill (stage, runner force-stop, verify) ──────────
  /** C3A r11: resolveForJs takes the JavaScript owner's permit; the probe holds a real exclusive owner for it. */
  private fun <T> asOwner(block: (SmartFinDatabaseCoordinator.Participant) -> T): T {
    val host = "phasec3a-r11-probe"
    val token = SmartFinDatabaseCoordinator.acquire(host)
    try { return SmartFinDatabaseCoordinator.withParticipant(token, block) } finally { SmartFinDatabaseCoordinator.release(host, token) }
  }
  private val journalMagic = byteArrayOf(0xd9.toByte(), 0xd5.toByte(), 0x05, 0xf9.toByte(), 0x20, 0xa1.toByte(), 0x63, 0xd7.toByte())
  private fun journalOf(file: File) = File(file.path + "-journal")
  private fun hasMagic(journal: File): Boolean = journal.isFile && journal.length() >= 8 &&
    journal.inputStream().use { input -> ByteArray(8).also { input.read(it) } }.contentEquals(journalMagic)
  private fun rollbackMode(file: File): Boolean = file.inputStream().use { input ->
    input.skip(18); val versions = ByteArray(2); input.read(versions) == 2 && versions[0].toInt() == 1 && versions[1].toInt() == 1
  }
  /** Kept open on purpose: its transaction is never committed; the runner force-stops (kills) this process. */
  @Volatile private var heldTransaction: SQLiteDatabase? = null

  /**
   * Stage: the active synthetic generation (seeded and closed by JavaScript) gets an UNCOMMITTED transaction through
   * Android SQLite itself (default rollback journal of the device, tiny page cache so pages spill to the database file
   * before COMMIT). The transaction is left open; the runner then kills the process. Nothing is copied or edited by hand.
   */
  @ReactMethod fun hotJournalStage(promise: Promise) = run(promise) {
    check(heldTransaction == null) { "A transaction is already held" }
    val file = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY).file
    val committed = sha(file)
    val db = SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS,
      SmartFinDatabaseLocation.KEEP_FILE)
    val mode = db.rawQuery("PRAGMA journal_mode", null).use { cursor -> cursor.moveToFirst(); cursor.getString(0) }
    db.rawQuery("PRAGMA cache_size=2", null).use { it.moveToFirst() }
    db.beginTransaction()
    db.execSQL("CREATE TABLE phasec3a_r11_uncommitted(id INTEGER PRIMARY KEY, payload BLOB NOT NULL)")
    repeat(400) { db.execSQL("INSERT INTO phasec3a_r11_uncommitted(payload) VALUES (randomblob(4096))") }
    db.execSQL("UPDATE accounts SET name = name || ' (uncommitted r11)'")
    heldTransaction = db
    val journal = journalOf(file)
    JSONObject().put("journalMode", mode).put("committedSha256", committed ?: JSONObject.NULL)
      .put("databaseSha256AfterSpill", sha(file) ?: JSONObject.NULL).put("journalBytes", journal.length())
      .put("journalMagic", hasMagic(journal)).put("rollbackMode", rollbackMode(file)).put("pid", android.os.Process.myPid()).toString()
  }

  /** Read-only evidence of the files after the kill (or after the recovery). Never opens SQLite. */
  @ReactMethod fun hotJournalEvidence(committedSha: String, promise: Promise) = run(promise) {
    val file = legacy()
    val journal = journalOf(file)
    val header = if (journal.isFile && journal.length() >= 8) journal.inputStream().use { input -> ByteArray(8).also { input.read(it) } } else ByteArray(0)
    JSONObject().put("journalExists", journal.isFile).put("journalBytes", if (journal.isFile) journal.length() else -1)
      .put("journalHeaderHex", header.joinToString("") { "%02x".format(it) }).put("journalMagic", hasMagic(journal))
      .put("rollbackMode", file.isFile && rollbackMode(file)).put("databaseSha256", sha(file) ?: JSONObject.NULL)
      .put("differsFromCommitted", sha(file) != committedSha).put("journalSha256", sha(journal) ?: JSONObject.NULL)
      .put("files", listing()).put("pid", android.os.Process.myPid()).toString()
  }

  /**
   * Native openers with a hot journal: the resolver without the owner (NO_RECOVERY, and RECOVERY_OWNER without a permit)
   * and the real receiver path (withDatabase) must refuse as pending and retryable, without opening for writing: database
   * and journal bytes identical before and after.
   */
  @ReactMethod fun hotJournalNativeRefusal(promise: Promise) = run(promise) {
    val file = legacy()
    val databaseBefore = sha(file)
    val journalBefore = sha(journalOf(file))
    fun refusal(block: () -> Unit): JSONObject = try { block(); JSONObject().put("result", "accepted") }
      catch (error: SmartFinDatabaseLocation.Unavailable) {
        JSONObject().put("code", error.code).put("retryable", error.retryable).put("recoveryRequired", error.recoveryRequired)
      }
    val native = refusal { SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY) }
    val ownerless = refusal { SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.RECOVERY_OWNER) }
    val receiver = refusal { SmartFinSubscriptionRemindersModule.withDatabase(context) { _ -> 0 } }
    JSONObject().put("native", native).put("ownerless", ownerless).put("receiver", receiver)
      .put("databaseUnchanged", sha(file) == databaseBefore).put("journalUnchanged", sha(journalOf(file)) == journalBefore)
      .put("journalStillHot", hasMagic(journalOf(file))).toString()
  }
  @ReactMethod fun saveRestart(json: String, promise: Promise) = run(promise) { File(context.filesDir, "phasec3a-restart.json").writeText(json); true }
  @ReactMethod fun readRestart(promise: Promise) = run(promise) { File(context.filesDir, "phasec3a-restart.json").readText() }

  // ─── Integrity before migrations r1 (additions; everything above is the C3A r11 probe unchanged) ────────────
  // Read-only native view of the synthetic database: Android SQLite opened OPEN_READONLY with NO_LOCALIZED_COLLATORS (no
  // android_metadata write) and KEEP_FILE (a corruption report never deletes the file). android_metadata is reported apart.
  private fun readOnlyDb(file: File): SQLiteDatabase = SQLiteDatabase.openDatabase(file.path, null,
    SQLiteDatabase.OPEN_READONLY or SQLiteDatabase.NO_LOCALIZED_COLLATORS, SmartFinDatabaseLocation.KEEP_FILE)
  private fun rowsJson(db: SQLiteDatabase, sql: String): JSONArray = db.rawQuery(sql, null).use { cursor ->
    val rows = JSONArray()
    while (cursor.moveToNext()) {
      val row = JSONObject()
      for (index in 0 until cursor.columnCount) row.put(cursor.getColumnName(index), when (cursor.getType(index)) {
        android.database.Cursor.FIELD_TYPE_NULL -> JSONObject.NULL
        android.database.Cursor.FIELD_TYPE_INTEGER -> cursor.getLong(index)
        android.database.Cursor.FIELD_TYPE_FLOAT -> cursor.getDouble(index)
        android.database.Cursor.FIELD_TYPE_BLOB -> "blob:" + cursor.getBlob(index).size
        else -> cursor.getString(index)
      })
      rows.put(row)
    }
    rows
  }
  private fun tableNames(db: SQLiteDatabase): List<String> {
    val tables = rowsJson(db, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    return (0 until tables.length()).map { tables.getJSONObject(it).getString("name") }
  }
  /**
   * Logical content: every table except android_metadata, rows in rowid order, as a SHA-256 per table plus its row count;
   * the financial tables, schema_migrations and financial_data_revision also verbatim. Never writes.
   */
  @ReactMethod fun logicalDump(promise: Promise) = run(promise) {
    val file = legacy()
    check(file.isFile) { "No synthetic database" }
    readOnlyDb(file).use { db ->
      val names = tableNames(db)
      val digest = JSONObject(); val counts = JSONObject()
      for (table in names) {
        if (table == "android_metadata") continue
        val rows = rowsJson(db, "SELECT * FROM \"" + table + "\" ORDER BY rowid")
        digest.put(table, MessageDigest.getInstance("SHA-256").digest(rows.toString().toByteArray()).joinToString("") { "%02x".format(it) })
        counts.put(table, rows.length())
      }
      val verbatim = JSONObject()
      for (table in listOf("accounts", "transactions", "installment_purchases", "installment_plan_revisions", "financial_data_revision", "schema_migrations"))
        if (table in names) verbatim.put(table, rowsJson(db, "SELECT * FROM \"" + table + "\" ORDER BY rowid"))
      JSONObject().put("tables", digest).put("rowCounts", counts).put("verbatim", verbatim)
        .put("schema", rowsJson(db, "SELECT type, name, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"))
        .put("androidMetadata", if ("android_metadata" in names) rowsJson(db, "SELECT * FROM android_metadata") else JSONObject.NULL)
        .put("journalMode", rowsJson(db, "PRAGMA journal_mode"))
        .put("databaseSha256", sha(file) ?: JSONObject.NULL).put("identity", identity(file)).put("files", listing()).toString()
    }
  }
  /** integrity_check of the synthetic file through the read-only native view (oracle of the corruption itself). */
  @ReactMethod fun nativeIntegrity(promise: Promise) = run(promise) {
    readOnlyDb(legacy()).use { db -> rowsJson(db, "PRAGMA integrity_check").toString() }
  }
  private fun varint(bytes: ByteArray, offset: Int): Pair<Long, Int> {
    var value = 0L
    for (index in 0 until 9) {
      val byte = bytes[offset + index].toInt() and 0xff
      if (index == 8) return Pair(value * 256 + byte, 9)
      value = value * 128 + (byte and 0x7f)
      if (byte < 128) return Pair(value, index + 1)
    }
    return Pair(value, 9)
  }
  /**
   * Real, reproducible page corruption of the CLOSED synthetic database (no JS binding), same algorithm as the Node test:
   * - "index": last payload byte of the first entry of the index leaf at [rootPage] changes, so the entry no longer
   *   matches its table row (row id 1 has serial type 9: the byte is the last character of the indexed value);
   * - "table": the table leaf (data) page at [rootPage] reports 60 fragmented bytes that do not exist.
   * sqlite_master and the header stay valid, so the resolver, the driver open and the structure check accept the file.
   */
  @ReactMethod fun corruptPage(kind: String, rootPage: Double, pageSize: Double, promise: Promise) = run(promise) {
    check(SmartFinDatabaseLocation.openJsBinding() == null) { "JS connection still bound" }
    val file = legacy()
    val before = sha(file)
    val bytes = file.readBytes()
    val page = (rootPage.toInt() - 1) * pageSize.toInt()
    val header = if (rootPage.toInt() == 1) 100 else 0
    val changed: Int
    when (kind) {
      "index" -> {
        check((bytes[page + header].toInt() and 0xff) == 0x0a) { "Not a leaf index page" }
        val cell = page + ((bytes[page + header + 8].toInt() and 0xff) shl 8) + (bytes[page + header + 9].toInt() and 0xff)
        val (payload, length) = varint(bytes, cell)
        changed = cell + length + payload.toInt() - 1
        bytes[changed] = (((bytes[changed].toInt() and 0xff) + 97) % 256).toByte()
      }
      "table" -> {
        check((bytes[page + header].toInt() and 0xff) == 0x0d) { "Not a leaf table page" }
        changed = page + header + 7
        bytes[changed] = 60
      }
      else -> throw IllegalArgumentException("Unknown corruption " + kind)
    }
    java.io.RandomAccessFile(file, "rw").use { raf -> raf.seek(changed.toLong()); raf.write(bytes, changed, 1); raf.fd.sync() }
    JSONObject().put("kind", kind).put("offset", changed).put("before", before ?: JSONObject.NULL).put("after", sha(file) ?: JSONObject.NULL)
      .put("identity", identity(file)).toString()
  }
  /** Read-only file mode (chmod) of the synthetic database, restored by the same campaign. */
  @ReactMethod fun setDatabaseReadOnly(readOnly: Boolean, promise: Promise) = run(promise) {
    val file = legacy()
    check(file.isFile) { "No synthetic database" }
    check(file.setWritable(!readOnly, false)) { "chmod failed" }
    JSONObject().put("canWrite", file.canWrite()).put("mode", Os.stat(file.path).st_mode).toString()
  }
  /** A second Android connection holding an EXCLUSIVE transaction on the synthetic file (released by releaseLock). */
  @Volatile private var lockHolder: SQLiteDatabase? = null
  @ReactMethod fun holdExclusiveLock(promise: Promise) = run(promise) {
    check(lockHolder == null) { "Lock already held" }
    val db = SQLiteDatabase.openDatabase(legacy().path, null, SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS,
      SmartFinDatabaseLocation.KEEP_FILE)
    db.beginTransaction() // BEGIN EXCLUSIVE on the probe's single executor thread; nothing is written
    lockHolder = db
    true
  }
  @ReactMethod fun releaseLock(promise: Promise) = run(promise) {
    val db = lockHolder
    if (db == null) false else { db.endTransaction(); db.close(); lockHolder = null; true }
  }
  /**
   * Integrity r1, scenario C: an UNCOMMITTED migration-like transaction on the active synthetic generation (migration 4
   * pending): its table, its version row, a ledger change and spilled pages, through Android SQLite (device rollback
   * journal, page cache of 2). Left open on purpose; the runner kills the process.
   */
  @ReactMethod fun hotJournalMigrationStage(promise: Promise) = run(promise) {
    check(heldTransaction == null) { "A transaction is already held" }
    val file = SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY).file
    val committed = sha(file)
    val db = SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS,
      SmartFinDatabaseLocation.KEEP_FILE)
    val mode = db.rawQuery("PRAGMA journal_mode", null).use { cursor -> cursor.moveToFirst(); cursor.getString(0) }
    db.rawQuery("PRAGMA cache_size=2", null).use { it.moveToFirst() }
    db.beginTransaction()
    db.execSQL("CREATE TABLE shared_loss_events(id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL)")
    db.execSQL("INSERT INTO schema_migrations VALUES (4, '2026-11-22T00:00:00.000Z')")
    db.execSQL("UPDATE accounts SET balance_amount = balance_amount + 1000000")
    db.execSQL("CREATE TABLE phaseint_uncommitted(id INTEGER PRIMARY KEY, payload BLOB NOT NULL)")
    repeat(400) { db.execSQL("INSERT INTO phaseint_uncommitted(payload) VALUES (randomblob(4096))") }
    heldTransaction = db
    val journal = journalOf(file)
    JSONObject().put("journalMode", mode).put("committedSha256", committed ?: JSONObject.NULL)
      .put("databaseSha256AfterSpill", sha(file) ?: JSONObject.NULL).put("journalBytes", journal.length())
      .put("journalMagic", hasMagic(journal)).put("rollbackMode", rollbackMode(file)).put("pid", android.os.Process.myPid()).toString()
  }
  @ReactMethod fun saveIntegrityRestart(json: String, promise: Promise) = run(promise) { File(context.filesDir, "phaseint-restart.json").writeText(json); true }
  @ReactMethod fun readIntegrityRestart(promise: Promise) = run(promise) { File(context.filesDir, "phaseint-restart.json").readText() }

  // ─── Integrity r1 attempt 3 (addition; everything above is the r1 probe unchanged) ─────────────────────────
  /**
   * Journal state of the synthetic database WITHOUT opening SQLite: header bytes 18-19 (file format write/read version:
   * 1 = rollback journal, 2 = WAL), sizes of the -wal, -shm and -journal files, physical identity, the resolver's generation
   * and the platform journal configuration (db_default_journal_mode, sqlite_compatibility_wal_flags). It only reads files;
   * reading (and closing) a descriptor of the main file releases the process's POSIX locks on it, as production's own
   * verifyOpened already does: harmless in this single-process campaign. The SHA-256 is only computed when [withSha] is set
   * (never while the driver connection is open).
   */
  @ReactMethod fun fileState(withSha: Boolean, promise: Promise) = run(promise) {
    val file = legacy()
    val header = ByteArray(20)
    val headerRead = file.isFile && file.length() >= 20 && java.io.DataInputStream(file.inputStream()).use { input -> input.readFully(header); true }
    fun size(suffix: String): Any = File(file.path + suffix).let { if (it.isFile) it.length() else JSONObject.NULL }
    val defaultMode = try {
      val id = android.content.res.Resources.getSystem().getIdentifier("db_default_journal_mode", "string", "android")
      if (id != 0) android.content.res.Resources.getSystem().getString(id) else JSONObject.NULL
    } catch (error: Exception) { "unavailable: " + error.javaClass.simpleName }
    val active = metadataJson()?.optJSONObject("activeGeneration")
    JSONObject().put("exists", file.isFile).put("size", if (file.isFile) file.length() else JSONObject.NULL)
      .put("writeVersion", if (headerRead) header[18].toInt() and 0xff else JSONObject.NULL)
      .put("readVersion", if (headerRead) header[19].toInt() and 0xff else JSONObject.NULL)
      .put("walBytes", size("-wal")).put("shmBytes", size("-shm")).put("journalBytes", size("-journal"))
      .put("identity", if (file.isFile) identity(file) else JSONObject.NULL)
      .put("generationId", active?.optString("generationId")?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
      .put("generationFileName", active?.optString("fileName")?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
      .put("generationFileIdentity", active?.optString("fileIdentity")?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
      .put("platformDefaultJournalMode", defaultMode)
      .put("compatibilityWalFlags", android.provider.Settings.Global.getString(context.contentResolver, "sqlite_compatibility_wal_flags") ?: JSONObject.NULL)
      .put("databaseSha256", if (withSha) sha(file) ?: JSONObject.NULL else JSONObject.NULL).toString()
  }
}
