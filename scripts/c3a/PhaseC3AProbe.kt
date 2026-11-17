package com.smartfin

// C3A instrumental probes. SYNTHETIC APK ONLY (com.smartfin.snapshot5b2.tests, release, database phase5b2_synthetic.db).
// Exercises the REAL SmartFinDatabaseLocation / withDatabase / Worker / receiver code of C3A on the device, inside the
// synthetic package's own private directories. It never touches com.smartfin, never opens a path outside this app's
// dataDir and only deletes files it owns: the resolver metadata, the restore journal marker and the synthetic database
// names (phase5b2_synthetic.db*, smartfin-<uuid>.db*, c3a-*.db*). Resets refuse while the JS connection is bound.

import android.content.Intent
import android.os.SystemClock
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

/**
 * C3A r9 (DIAGNOSIS ONLY). Physical captures of a synthetic SQLite file with plain file I/O: SQLite is never opened here
 * and nothing is written to the measured file. Each capture reads the whole file once (identity, size and times before and
 * after the read), hashes it (SHA-256 of the file and of every page; page size from header bytes 16-17) and stores an exact
 * copy plus one JSON line in this package's external files dir (phasec3a-physical/), which the diagnostic runner pulls.
 * Disarmed unless the diagnostic campaign created the marker file; it never throws into its caller.
 * Limitation, recorded in every capture: closing the reading descriptor releases the POSIX locks this process holds on the
 * file. Inside an open connection a capture is taken only while the connection is idle (no transaction; SQLite in
 * rollback-journal mode then holds no lock) and is skipped when a -wal file exists.
 */
object PhaseC3APhysical {
  private const val MARKER = "phasec3a-physical-armed"
  private const val MAX_CAPTURES = 96
  private val sequence = java.util.concurrent.atomic.AtomicInteger(0)
  private val SYNTHETIC = Regex("(phase5b2_synthetic|c3a-exp-[abc])\\.db")
  fun armed(context: android.content.Context) = File(context.filesDir, MARKER).isFile
  fun arm(context: android.content.Context, enabled: Boolean) {
    val marker = File(context.filesDir, MARKER)
    if (enabled) marker.writeText("synthetic diagnosis") else marker.delete()
  }
  fun directory(context: android.content.Context): File =
    File(context.getExternalFilesDir(null), "phasec3a-physical").also { check(it.isDirectory || it.mkdirs()) }
  private fun hex(bytes: ByteArray, from: Int, to: Int): String {
    val out = StringBuilder((to - from) * 2)
    for (i in from until to) out.append("%02x".format(bytes[i].toInt() and 0xff))
    return out.toString()
  }
  private fun sha(bytes: ByteArray, from: Int, length: Int): String =
    MessageDigest.getInstance("SHA-256").apply { update(bytes, from, length) }.digest().joinToString("") { "%02x".format(it) }
  private fun stat(file: File): JSONObject = try {
    val s = Os.stat(file.path)
    JSONObject().put("identity", "${s.st_dev}:${s.st_ino}").put("size", s.st_size).put("ctimeSec", s.st_ctime)
      .put("mtimeSec", s.st_mtime).put("mtimeMs", file.lastModified())
  } catch (error: Exception) { JSONObject().put("absent", true) }
  private fun sidecars(file: File): JSONObject = JSONObject().apply {
    for (suffix in listOf("-journal", "-wal", "-shm")) {
      val side = File(file.path + suffix)
      put(suffix.substring(1), if (side.exists()) side.length() else JSONObject.NULL)
    }
  }
  private fun metadataSummary(context: android.content.Context): Any {
    val file = File(context.noBackupFilesDir, "smartfin-database-location.json")
    if (!file.isFile) return JSONObject.NULL
    return try {
      val active = JSONObject(file.readText()).getJSONObject("activeGeneration")
      JSONObject().put("generationId", active.opt("generationId")).put("status", active.opt("status"))
        .put("origin", active.opt("origin")).put("fileIdentity", active.opt("fileIdentity")).put("recordedAt", active.opt("recordedAt"))
    } catch (error: Exception) { JSONObject().put("unparsed", true) }
  }
  /** Never throws: a failed capture is itself recorded (captureError) and the caller continues unchanged. */
  fun capture(context: android.content.Context, label: String, file: File? = null, connection: SQLiteDatabase? = null,
      component: String? = null, result: String? = null): JSONObject? {
    if (!armed(context)) return null
    return try {
      record(context, label, file ?: context.getDatabasePath(SmartFinDatabaseLocation.LEGACY_FILE), connection, component, result)
    } catch (error: Exception) {
      try { append(context, JSONObject().put("label", label).put("nonce", PhaseC3AProcess.nonce ?: "none")
        .put("elapsedRealtimeNanos", SystemClock.elapsedRealtimeNanos()).put("captureError", error.javaClass.simpleName)) } catch (_: Exception) {}
      null
    }
  }
  @Synchronized private fun record(context: android.content.Context, label: String, file: File, connection: SQLiteDatabase?,
      component: String?, result: String?): JSONObject {
    check(context.packageName == "com.smartfin.snapshot5b2.tests") { "Synthetic package required" }
    check(SYNTHETIC.matches(file.name) && file.canonicalPath.startsWith(context.dataDir.canonicalPath + "/")) { "Not a synthetic database" }
    val seq = sequence.incrementAndGet()
    check(seq <= MAX_CAPTURES) { "Too many captures" }
    val nonce = PhaseC3AProcess.nonce ?: "none"
    val wal = File(file.path + "-wal")
    val value = JSONObject().put("seq", seq).put("label", label).put("pid", android.os.Process.myPid()).put("nonce", nonce)
      .put("elapsedRealtimeNanos", SystemClock.elapsedRealtimeNanos()).put("wallMs", System.currentTimeMillis())
      .put("thread", Thread.currentThread().name).put("component", component ?: JSONObject.NULL)
      .put("stack", JSONArray(Thread.currentThread().stackTrace.map { "${it.className}.${it.methodName}" }
        .filter { it.startsWith("com.smartfin.") && !it.startsWith("com.smartfin.PhaseC3APhysical") }.take(12)))
      .put("file", file.name).put("locale", java.util.Locale.getDefault().toString()).put("result", result ?: JSONObject.NULL)
      .put("metadata", metadataSummary(context)).put("sidecars", sidecars(file))
      .put("connection", when { connection == null -> "none"; !connection.isOpen -> "closed"; connection.inTransaction() -> "open:inTransaction"; else -> "open:idle" })
    if (!file.isFile) return append(context, value.put("present", false))
    if (connection != null && connection.isOpen && (connection.inTransaction() || wal.exists()))
      return append(context, value.put("present", true).put("skipped", if (wal.exists()) "wal-present" else "transaction-active"))
    val before = stat(file)
    val bytes = file.readBytes()
    val after = stat(file)
    val pageSize = if (bytes.size >= 100) (((bytes[16].toInt() and 0xff) shl 8) or (bytes[17].toInt() and 0xff)).let { if (it == 1) 65536 else it } else 0
    val pages = JSONArray()
    if (pageSize > 0) { var offset = 0; while (offset < bytes.size) { val length = minOf(pageSize, bytes.size - offset); pages.put(sha(bytes, offset, length)); offset += length } }
    val copy = File(directory(context), "%03d-%s-%s.db".format(seq, nonce.take(8), label.replace(Regex("[^A-Za-z0-9.-]"), "_")))
    check(!copy.exists()) { "Capture copy exists" }
    copy.writeBytes(bytes)
    return append(context, value.put("present", true).put("statBefore", before).put("statAfter", after)
      .put("stable", before.toString() == after.toString() && before.optLong("size", -1) == bytes.size.toLong())
      .put("size", bytes.size).put("sha256", sha(bytes, 0, bytes.size)).put("pageSize", pageSize)
      .put("header", hex(bytes, 0, minOf(100, bytes.size))).put("pages", pages).put("copy", copy.name))
  }
  private fun append(context: android.content.Context, value: JSONObject): JSONObject {
    File(directory(context), "captures.jsonl").appendText(value.toString() + "\n")
    return value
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
      val answer = JSONObject(SmartFinDatabaseLocation.resolveForJs(context))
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
  @ReactMethod fun saveRestart(json: String, promise: Promise) = run(promise) { File(context.filesDir, "phasec3a-restart.json").writeText(json); true }
  @ReactMethod fun readRestart(promise: Promise) = run(promise) { File(context.filesDir, "phasec3a-restart.json").readText() }

  // ─── C3A r9 (DIAGNOSIS ONLY): physical captures and open-mode experiments on synthetic copies ────────────
  private fun physicalSummary(value: JSONObject): JSONObject = JSONObject(value.toString()).apply { remove("pages") }
  @ReactMethod fun physicalArm(enabled: Boolean, promise: Promise) = run(promise) { PhaseC3APhysical.arm(context, enabled); PhaseC3APhysical.armed(context) }
  @ReactMethod fun physicalCapture(label: String, promise: Promise) = run(promise) {
    check(Regex("[A-Za-z0-9.-]{1,48}").matches(label)) { "Invalid capture label" }
    physicalSummary(PhaseC3APhysical.capture(context, label, component = "js") ?: JSONObject().put("disarmed", true)).toString()
  }
  /** Three byte-identical copies of the closed legacy file (plain file I/O), one per open-mode experiment. */
  @ReactMethod fun physicalPrepareCopies(promise: Promise) = run(promise) {
    check(SmartFinDatabaseLocation.openJsBinding() == null) { "JS connection still bound" }
    val source = legacy()
    check(source.isFile && !File(source.path + "-wal").exists()) { "Closed legacy file required" }
    val bytes = source.readBytes()
    val result = JSONObject().put("source", JSONObject().put("identity", identity(source)).put("sha256", sha(source)))
    for (mode in listOf("a", "b", "c")) {
      val target = File(directory(), "c3a-exp-$mode.db")
      check(!target.exists()) { "Experiment copy exists" }
      target.writeBytes(bytes)
      check(sha(target) == sha(source)) { "Experiment copy differs" }
      result.put(mode, JSONObject().put("identity", identity(target)).put("sha256", sha(target)))
    }
    result.toString()
  }
  /**
   * One open-mode experiment on its own copy, outside the receiver: a = withDatabase's mode (OPEN_READWRITE, KEEP_FILE),
   * b = OPEN_READONLY, c = OPEN_READWRITE | NO_LOCALIZED_COLLATORS. Same configuration and read as the production path
   * (foreign keys, then SmartFinFinancialDeletion.state), with a capture after each step.
   */
  @ReactMethod fun physicalExperiment(mode: String, promise: Promise) = run(promise) {
    val flags = when (mode) {
      "a" -> SQLiteDatabase.OPEN_READWRITE
      "b" -> SQLiteDatabase.OPEN_READONLY
      "c" -> SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS
      else -> throw IllegalArgumentException("Unknown experiment")
    }
    val file = File(directory(), "c3a-exp-$mode.db")
    check(file.isFile) { "Experiment copy missing" }
    val captures = JSONArray()
    fun cap(label: String, db: SQLiteDatabase? = null, result: String? = null) {
      captures.put(physicalSummary(PhaseC3APhysical.capture(context, "exp-$mode.$label", file, db, "experiment:$mode", result) ?: JSONObject().put("disarmed", true)))
    }
    cap("before")
    var outcome = "ok"
    var foreignKeys = -1
    try {
      val db = SQLiteDatabase.openDatabase(file.path, null, flags, SmartFinDatabaseLocation.KEEP_FILE)
      try {
        cap("afterOpen", db)
        db.setForeignKeyConstraintsEnabled(true)
        foreignKeys = db.rawQuery("PRAGMA foreign_keys", null).use { if (it.moveToFirst()) it.getInt(0) else -1 }
        if (mode != "b") check(foreignKeys == 1) { "Foreign keys not enabled" }
        cap("afterConfigure", db)
        val receipt = SmartFinFinancialDeletion.state(db)
        cap("afterRead", db, if (receipt == null) "none" else "receipt")
      } finally { db.close() }
      cap("afterClose")
    } catch (error: Exception) { outcome = error.javaClass.simpleName; cap("afterError", null, outcome) }
    JSONObject().put("mode", mode).put("flags", flags).put("foreignKeys", foreignKeys).put("outcome", outcome).put("captures", captures).toString()
  }
  /** The production native opener called directly (no receiver, no BOOT_COMPLETED): withDatabase + the recover read. */
  @ReactMethod fun physicalDirect(promise: Promise) = run(promise) {
    val result = SmartFinSubscriptionRemindersModule.withDatabase(context) { db -> SmartFinFinancialDeletion.state(db)?.optString("phase") ?: "none" }
    JSONObject().put("result", result ?: JSONObject.NULL).toString()
  }
  @ReactMethod fun physicalRecords(promise: Promise) = run(promise) {
    val file = File(PhaseC3APhysical.directory(context), "captures.jsonl")
    JSONArray(if (!file.isFile) listOf<JSONObject>() else file.readLines().filter { it.isNotBlank() }.map { physicalSummary(JSONObject(it)) }).toString()
  }
}
