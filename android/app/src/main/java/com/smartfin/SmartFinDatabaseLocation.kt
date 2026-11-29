package com.smartfin

import android.content.Context
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteAccessPermException
import android.database.sqlite.SQLiteCantOpenDatabaseException
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import android.database.sqlite.SQLiteDatabaseLockedException
import android.database.sqlite.SQLiteDiskIOException
import android.database.sqlite.SQLiteException
import android.database.sqlite.SQLiteFullException
import android.database.sqlite.SQLiteReadOnlyDatabaseException
import android.os.Build
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import org.json.JSONObject

/**
 * Single source of truth for the active SmartFin SQLite file (phase C3A).
 * JavaScript asks this object through SmartFinDatabaseLifecycle; native openers call it directly.
 * It never creates, deletes, renames or writes a database file. It only writes its own metadata
 * (outside SQLite, in noBackupFilesDir) and only selects a file recorded in that metadata, except the
 * one-time adoption of an existing smartfin.db and an explicitly initialized fresh installation.
 */
object SmartFinDatabaseLocation {
  const val LEGACY_FILE = "smartfin.db"
  const val FORMAT_VERSION = 1
  private val GENERATION_FILE = Regex("smartfin-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.db")
  private val lock = Any()
  /** Tables present in every SmartFin schema since the first release (the minimum a SmartFin database must show). */
  private val REQUIRED_TABLES = listOf("accounts", "categories", "transactions")
  private val SQLITE_HEADER = "SQLite format 3\u0000".toByteArray(Charsets.US_ASCII)
  /** Android's default handler DELETES a database reported as corrupt; a SmartFin file is never deleted or rebuilt. */
  val KEEP_FILE = DatabaseErrorHandler { _ -> }
  /**
   * C3A r11: internal result of [inspect], never handed to callers. The read-only check met a HOT rollback journal (a
   * transaction interrupted before COMMIT): SQLite answers SQLITE_READONLY_ROLLBACK because only a read-write connection
   * may roll it back. It says nothing about the content, so it is never a corruption.
   */
  private const val HOT_JOURNAL = "HOT_JOURNAL"
  /** First 8 bytes of every rollback journal written by SQLite (pager.c aJournalMagic). */
  private val JOURNAL_MAGIC = byteArrayOf(0xd9.toByte(), 0xd5.toByte(), 0x05, 0xf9.toByte(), 0x20, 0xa1.toByte(), 0x63, 0xd7.toByte())
  /** Refusals that a later attempt may clear (the database itself is not judged): retryable, no recovery required. */
  private val TRANSIENT = setOf("DATABASE_RECOVERY_PENDING", "DATABASE_BUSY")
  private fun refusal(code: String) = if (code in TRANSIENT) Unavailable(code, true, false) else Unavailable(code, false, true)
  private fun pendingIfHot(code: String) = if (code == HOT_JOURNAL) "DATABASE_RECOVERY_PENDING" else code
  // C3A r5 (D-5): generation bound by each JavaScript open attempt (attemptId -> generationId), process memory only.
  // An entry lives from the resolution until the connection is released (close, refusal) or the attempt is classified.
  private val jsBindings = LinkedHashMap<String, String>()
  /** What the resolution recorded for one JS open attempt; the only evidence a later open failure is classified with. */
  private class OpenAttempt(val generationId: String, val fileName: String, val fileIdentity: String?)
  // C3A r5 (D-5): bounded attemptId -> attempt record, consumed when read; the eldest is evicted (classified as unknown).
  const val MAX_OPEN_ATTEMPTS = 8
  private val attempts = LinkedHashMap<String, OpenAttempt>()

  enum class Policy {
    /** Only the JavaScript open path under the exclusive coordinator owner. */
    RECOVERY_OWNER,
    /** Receivers, Worker, reminder module, financial deletion and capture: never initialize. */
    NO_RECOVERY,
  }

  class Unavailable(val code: String, val retryable: Boolean, val recoveryRequired: Boolean) :
    IllegalStateException("SmartFin database unavailable: $code")

  data class Active(
    val fileName: String,
    val file: File,
    val installationId: String,
    val datasetId: String,
    val generationId: String,
    val locationEpoch: Long,
    val fileIdentity: String?,
    val freshInstall: Boolean,
  ) {
    fun toJson(): JSONObject = JSONObject().put("fileName", fileName).put("installationId", installationId)
      .put("datasetId", datasetId).put("generationId", generationId).put("locationEpoch", locationEpoch)
      .put("fileIdentity", fileIdentity ?: JSONObject.NULL)
  }

  private class Meta(
    val installationId: String,
    val datasetId: String,
    val generationId: String,
    val fileName: String,
    val status: String,
    val fileIdentity: String?,
    val locationEpoch: Long,
  ) {
    fun toActive(file: File, freshInstall: Boolean) =
      Active(fileName, file, installationId, datasetId, generationId, locationEpoch, fileIdentity, freshInstall)
  }

  private fun metadataFile(context: Context) = AtomicFile(File(context.noBackupFilesDir, "smartfin-database-location.json"))
  private fun journalFile(context: Context) = File(context.noBackupFilesDir, "smartfin-restore-journal.json")
  private fun databaseDirectory(context: Context): File = context.getDatabasePath(LEGACY_FILE).parentFile
    ?: throw IllegalStateException("Database directory unavailable")

  private fun timestamp(): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).run {
    timeZone = TimeZone.getTimeZone("UTC"); format(Date())
  }

  private fun uuid(value: String): String = value.also { check(UUID.fromString(it).toString() == it) }

  /** Device + inode: SQLite updates the main file in place, so a different value means another file. */
  private fun identity(file: File): String {
    val stat = Os.stat(file.path)
    return "${stat.st_dev}:${stat.st_ino}"
  }

  /**
   * C3A r2 (D-1): read-only content check before anything opens the file for writing. Null when the file is a SmartFin
   * SQLite database; otherwise the refusal code. Never writes, repairs, deletes or localizes the file.
   */
  private fun inspect(file: File): String? {
    if (!file.isFile) return "DATABASE_LOST"
    if (file.length() == 0L) return "DATABASE_EMPTY"
    val header = ByteArray(SQLITE_HEADER.size)
    val read = try {
      file.inputStream().use { input ->
        var total = 0
        while (total < header.size) { val n = input.read(header, total, header.size - total); if (n < 0) break; total += n }
        total
      }
    } catch (_: FileNotFoundException) {
      // C3A r11: the file exists but cannot be opened for reading (permissions): not a content judgement.
      return if (file.isFile && !file.canRead()) "DATABASE_ACCESS_DENIED" else "DATABASE_IO_ERROR"
    } catch (_: IOException) { return "DATABASE_IO_ERROR" }
    if (read < header.size || !header.contentEquals(SQLITE_HEADER)) return "DATABASE_INVALID"
    return try {
      SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY or SQLiteDatabase.NO_LOCALIZED_COLLATORS, KEEP_FILE).use { db ->
        val found = db.rawQuery("SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('accounts','categories','transactions')", null)
          .use { cursor -> if (cursor.moveToFirst()) cursor.getInt(0) else 0 }
        if (found == REQUIRED_TABLES.size) null else "SCHEMA_UNRECOGNIZED"
      }
    } catch (error: SQLiteException) { sqliteFailure(file, error) }
    catch (_: Exception) { "DATABASE_OPEN_FAILED" }
  }

  /**
   * C3A r11: only the evidence SQLite gives is used. Corruption (SQLITE_CORRUPT, SQLITE_NOTADB) is DATABASE_INVALID; a
   * read-only refusal is a hot journal only when the rollback journal on disk is hot ([hasHotJournal]); lock, permission
   * and storage failures keep their own codes; anything else is undetermined (DATABASE_OPEN_FAILED), never a corruption.
   */
  private fun sqliteFailure(file: File, error: SQLiteException): String = when (error) {
    is SQLiteDatabaseCorruptException -> "DATABASE_INVALID"
    is SQLiteReadOnlyDatabaseException -> if (hasHotJournal(file)) HOT_JOURNAL else "DATABASE_OPEN_FAILED"
    is SQLiteDatabaseLockedException -> "DATABASE_BUSY"
    is SQLiteAccessPermException -> "DATABASE_ACCESS_DENIED"
    is SQLiteCantOpenDatabaseException -> if (file.isFile && !file.canRead()) "DATABASE_ACCESS_DENIED" else "DATABASE_IO_ERROR"
    is SQLiteDiskIOException, is SQLiteFullException -> "DATABASE_IO_ERROR"
    else -> "DATABASE_OPEN_FAILED"
  }

  /**
   * C3A r11: a rollback journal is recoverable automatically only when SQLite itself wrote it for an interrupted transaction:
   * it exists, is not empty, starts with SQLite's journal magic (a COMMIT zeroes it in PERSIST mode, empties it in TRUNCATE
   * mode, removes it in DELETE mode) and the database is in rollback mode (header bytes 18-19 = 1; WAL does not use it).
   * A non-zero header WITHOUT the magic is not a journal SQLite can replay: SQLite would discard it, which could leave
   * uncommitted pages of a damaged journal in place, so it is never treated as recoverable (undetermined refusal).
   * Read only: the journal is never written, truncated or deleted here.
   */
  private fun hasHotJournal(file: File): Boolean {
    val journal = File(file.path + "-journal")
    if (!journal.isFile || journal.length() == 0L) return false
    return try {
      val journalHeader = ByteArray(JOURNAL_MAGIC.size)
      val journalRead = journal.inputStream().use { it.read(journalHeader) }
      val versions = ByteArray(2)
      val databaseRead = file.inputStream().use { input -> if (input.skip(18) == 18L) input.read(versions) else -1 }
      journalRead == JOURNAL_MAGIC.size && journalHeader.contentEquals(JOURNAL_MAGIC) && databaseRead == 2 &&
        versions[0].toInt() == 1 && versions[1].toInt() == 1
    } catch (_: IOException) { false }
  }

  /**
   * C3A r11: rolls a hot journal back with SQLite itself, only under the JavaScript exclusive owner (while it is held the
   * coordinator grants no independent participant, and the driver has not opened yet: no other SmartFin connection
   * exists). Read-write WITHOUT CREATE (a missing file is never created), no localized collators (android_metadata is not
   * touched), KEEP_FILE (nothing is deleted on a corruption report) and, on API 28+ where Android may switch an
   * unconfigured connection to its compatibility WAL, an explicit rollback journal mode so the recovery never changes the
   * journal mode recorded in the file. The only statement reads sqlite_master; SQLite rolls the interrupted transaction
   * back before it (committed pages restored). Afterwards the same physical identity and the full read-only check are
   * required. Nothing here edits pages or journals.
   */
  private fun recoverHotJournal(file: File, policy: Policy, owner: SmartFinDatabaseCoordinator.Participant?) {
    // Native openers never recover: the JavaScript owner will, on its next open.
    if (policy != Policy.RECOVERY_OWNER || owner == null || owner.token == null) throw refusal("DATABASE_RECOVERY_PENDING")
    SmartFinDatabaseCoordinator.assertParticipant(owner)
    val before = identity(file)
    try {
      openForJournalRecovery(file).use { db ->
        db.rawQuery("SELECT count(*) FROM sqlite_master", null).use { cursor -> check(cursor.moveToFirst()) }
      }
    } catch (error: SQLiteException) {
      // A failed rollback (permissions, storage, lock) does not prove a corruption: its own code, or pending if still hot.
      throw refusal(pendingIfHot(sqliteFailure(file, error)))
    }
    if (!file.isFile) throw refusal("DATABASE_LOST")
    if (identity(file) != before) throw refusal("FILE_IDENTITY_MISMATCH")
    inspect(file)?.let { code -> throw refusal(pendingIfHot(code)) }
  }

  private fun openForJournalRecovery(file: File): SQLiteDatabase {
    val flags = SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
      SQLiteDatabase.openDatabase(file, SQLiteDatabase.OpenParams.Builder().setOpenFlags(flags).setErrorHandler(KEEP_FILE)
        .setJournalMode("PERSIST").build())
    else SQLiteDatabase.openDatabase(file.path, null, flags, KEEP_FILE)
  }

  /** Content of a recorded or adoptable file: valid, recovered from a hot journal (JavaScript owner only), or refused. */
  private fun requireContent(file: File, policy: Policy, owner: SmartFinDatabaseCoordinator.Participant?) {
    when (val code = inspect(file)) {
      null -> return
      HOT_JOURNAL -> recoverHotJournal(file, policy, owner)
      else -> throw refusal(code)
    }
  }

  private fun readMetadata(context: Context): JSONObject? {
    val text = try {
      metadataFile(context).openRead().bufferedReader(Charsets.UTF_8).use { it.readText() }
    } catch (_: FileNotFoundException) {
      return null
    }
    return try { JSONObject(text) } catch (_: Exception) { throw Unavailable("METADATA_CORRUPT", false, true) }
  }

  private fun writeMetadata(context: Context, value: JSONObject) {
    val file = metadataFile(context)
    val stream = file.startWrite()
    try {
      stream.write(value.toString().toByteArray(Charsets.UTF_8))
      file.finishWrite(stream)
    } catch (error: Exception) {
      file.failWrite(stream)
      throw error
    }
  }

  private fun parse(value: JSONObject): Meta {
    // C3A r2 (D-4): only the JSON integer 1. No implicit conversion ("1", 1.5, true, null, out of range or future).
    val version = value.opt("formatVersion")
    if (version !is Int || version != FORMAT_VERSION) throw Unavailable("METADATA_UNSUPPORTED", false, true)
    val fileName = try {
      value.getJSONObject("activeGeneration").getString("fileName")
    } catch (_: Exception) {
      throw Unavailable("METADATA_INVALID", false, true)
    }
    if (fileName != LEGACY_FILE && !GENERATION_FILE.matches(fileName)) throw Unavailable("GENERATION_UNRECOGNIZED", false, true)
    try {
      val active = value.getJSONObject("activeGeneration")
      val status = active.getString("status")
      val identity = if (active.isNull("fileIdentity")) null else active.getString("fileIdentity")
      val epoch = value.getLong("locationEpoch")
      check(status == "initializing" || status == "active")
      check((status == "active") == (identity != null))
      check(epoch >= 1)
      return Meta(uuid(value.getString("installationId")), uuid(value.getString("datasetId")),
        uuid(active.getString("generationId")), fileName, status, identity, epoch)
    } catch (_: Exception) {
      throw Unavailable("METADATA_INVALID", false, true)
    }
  }

  private fun newMetadata(status: String, origin: String): JSONObject = JSONObject()
    .put("formatVersion", FORMAT_VERSION)
    .put("installationId", UUID.randomUUID().toString())
    .put("datasetId", UUID.randomUUID().toString())
    .put("locationEpoch", 1)
    .put("activeGeneration", JSONObject()
      .put("generationId", UUID.randomUUID().toString())
      .put("fileName", LEGACY_FILE)
      .put("status", status)
      .put("origin", origin)
      .put("fileIdentity", JSONObject.NULL)
      .put("recordedAt", timestamp()))

  /** Decision table (C2 §3, adapted to recorded metadata). The result never depends only on which files exist. */
  fun resolve(context: Context, policy: Policy, owner: SmartFinDatabaseCoordinator.Participant? = null): Active = synchronized(lock) {
    // C3A has no restore recovery: a pending journal blocks every open, including the JS owner.
    if (journalFile(context).exists()) throw Unavailable("RESTORE_PENDING", true, true)
    val directory = databaseDirectory(context)
    val recorded = readMetadata(context)
    if (recorded != null) {
      val meta = parse(recorded)
      val file = File(directory, meta.fileName)
      if (meta.status == "initializing") {
        if (policy != Policy.RECOVERY_OWNER) throw Unavailable("NOT_INITIALIZED", false, false)
        return@synchronized meta.toActive(file, true)
      }
      if (!file.isFile) throw Unavailable("DATABASE_LOST", false, true)
      if (identity(file) != meta.fileIdentity) throw Unavailable("FILE_IDENTITY_MISMATCH", false, true)
      requireContent(file, policy, owner)
      return@synchronized meta.toActive(file, false)
    }
    val names = directory.list()?.toList() ?: emptyList()
    if (names.any { GENERATION_FILE.matches(it) }) throw Unavailable("POINTER_LOST", false, true)
    val legacy = File(directory, LEGACY_FILE)
    if (legacy.isFile) {
      // C3A r2 (D-1): an empty, non-SQLite or unrecognized legacy file is never adopted nor treated as a fresh
      // installation; it is kept untouched and recovery is required.
      requireContent(legacy, policy, owner)
      // One atomic metadata write; the database file itself is not touched, copied or renamed.
      val adopted = newMetadata("active", "legacyAdoption")
      adopted.getJSONObject("activeGeneration").put("fileIdentity", identity(legacy))
      writeMetadata(context, adopted)
      return@synchronized parse(adopted).toActive(legacy, false)
    }
    if (policy != Policy.RECOVERY_OWNER) throw Unavailable("NOT_INITIALIZED", false, false)
    val fresh = newMetadata("initializing", "freshInstall")
    writeMetadata(context, fresh)
    parse(fresh).toActive(legacy, true)
  }

  /** Called by JS after the fresh file was created, migrated and verified. Idempotent. */
  fun confirmFreshInstall(context: Context, generationId: String) = synchronized(lock) {
    if (journalFile(context).exists()) throw Unavailable("RESTORE_PENDING", true, true)
    val recorded = readMetadata(context) ?: throw Unavailable("METADATA_MISSING", false, true)
    val meta = parse(recorded)
    check(meta.generationId == generationId) { "Generation changed during initialization" }
    if (meta.status != "active") {
      val file = File(databaseDirectory(context), meta.fileName)
      check(file.isFile) { "Initialized database file missing" }
      recorded.getJSONObject("activeGeneration").put("status", "active")
        .put("fileIdentity", identity(file)).put("recordedAt", timestamp())
      writeMetadata(context, recorded)
    }
  }

  /** Resolution for the JS driver. Refusals are data (status=refused), never a guessed file name. */
  fun resolveForJs(context: Context, owner: SmartFinDatabaseCoordinator.Participant): String = try {
    synchronized(lock) {
      val active = resolve(context, Policy.RECOVERY_OWNER, owner)
      // C3A r5 (D-5): every resolution handed to the driver is a distinct attempt with its own binding and record.
      val attemptId = UUID.randomUUID().toString()
      jsBindings[attemptId] = active.generationId
      attempts[attemptId] = OpenAttempt(active.generationId, active.fileName, active.fileIdentity)
      while (attempts.size > MAX_OPEN_ATTEMPTS) attempts.remove(attempts.keys.first())
      active.toJson().put("status", if (active.freshInstall) "create" else "open").put("attemptId", attemptId).toString()
    }
  } catch (error: Unavailable) {
    JSONObject().put("status", "refused").put("code", error.code).put("retryable", error.retryable)
      .put("recoveryRequired", error.recoveryRequired).toString()
  }

  /**
   * C3A r2 (D-1): called by JS right after the driver opened the resolved file and BEFORE any schema statement or
   * migration. Re-reads the metadata and proves the file at the path is still the expected generation: same generation,
   * same physical identity and SmartFin content (active), or an existing file (fresh installation being initialized).
   */
  fun verifyOpened(context: Context, generationId: String) = synchronized(lock) {
    if (journalFile(context).exists()) throw Unavailable("RESTORE_PENDING", true, true)
    val meta = parse(readMetadata(context) ?: throw Unavailable("METADATA_MISSING", false, true))
    if (meta.generationId != generationId) throw Unavailable("GENERATION_CHANGED", false, true)
    val file = File(databaseDirectory(context), meta.fileName)
    if (!file.isFile) throw Unavailable("DATABASE_LOST", false, true)
    if (meta.status == "active") {
      if (identity(file) != meta.fileIdentity) throw Unavailable("FILE_IDENTITY_MISMATCH", false, true)
      // Never recovers here: the driver connection is already open. A hot journal at this point stays pending.
      inspect(file)?.let { code -> throw refusal(pendingIfHot(code)) }
    }
  }

  fun verifyOpenedForJs(context: Context, generationId: String): String = try {
    verifyOpened(context, generationId)
    JSONObject().put("status", "verified").toString()
  } catch (error: Unavailable) {
    JSONObject().put("status", "refused").put("code", error.code).put("retryable", error.retryable)
      .put("recoveryRequired", error.recoveryRequired).toString()
  }

  /** Close or refusal of the JS connection of this generation: every binding and attempt record of it is dropped. */
  fun releaseJsBinding(generationId: String) = synchronized(lock) {
    jsBindings.values.removeAll { it == generationId }
    attempts.values.removeAll { it.generationId == generationId }
  }

  /** A future activation (C3B) must refuse while the JS connection of another generation is still open. */
  fun openJsBinding(): String? = synchronized(lock) { jsBindings.values.firstOrNull() }

  /** Probe/diagnostics: number of attempt records currently kept (bounded by MAX_OPEN_ATTEMPTS). */
  fun pendingOpenAttempts(): Int = synchronized(lock) { attempts.size }

  /**
   * C3A r5 (D-5): the JS driver reports EVERY native open failure as "Could not open database" (lib/sqlite.core.js drops
   * the native message). JavaScript then asks here, with the attemptId of that resolution, why THIS attempt failed. The
   * attempt record is consumed and only this attempt's binding is released; metadata, files and other attempts are left
   * untouched. DATABASE_LOST requires the evidence recorded by the resolution: a registered identity for this generation,
   * metadata still naming the same generation, file and identity, and the path now missing (ENOENT). Anything that cannot
   * be proven keeps its own code or DATABASE_OPEN_FAILED; nothing here opens, creates, writes or deletes a database file.
   */
  fun classifyOpenFailure(context: Context, attemptId: String): Unavailable = synchronized(lock) {
    val attempt = attempts.remove(attemptId)
    jsBindings.remove(attemptId)
    if (attempt == null) return@synchronized Unavailable("OPEN_ATTEMPT_UNKNOWN", false, true)
    // Unreadable metadata, a missing directory or any other unexpected I/O failure is typed, never a loss.
    try { classifyAttempt(context, attempt) } catch (_: Exception) { Unavailable("DATABASE_IO_ERROR", false, true) }
  }

  private fun classifyAttempt(context: Context, attempt: OpenAttempt): Unavailable {
    if (journalFile(context).exists()) return Unavailable("RESTORE_PENDING", true, true)
    val meta = try {
      parse(readMetadata(context) ?: return Unavailable("METADATA_MISSING", false, true))
    } catch (error: Unavailable) { return error }
    if (meta.generationId != attempt.generationId || meta.fileName != attempt.fileName) return Unavailable("GENERATION_CHANGED", false, true)
    // A fresh installation being initialized has no registered file to lose: its open failure is never a loss.
    val registered = attempt.fileIdentity ?: return Unavailable("DATABASE_OPEN_FAILED", false, true)
    if (meta.fileIdentity != registered) return Unavailable("GENERATION_CHANGED", false, true)
    val file = File(databaseDirectory(context), attempt.fileName)
    val stat = try { Os.stat(file.path) } catch (error: ErrnoException) {
      return when (error.errno) {
        OsConstants.ENOENT -> Unavailable("DATABASE_LOST", false, true)
        OsConstants.EACCES, OsConstants.EPERM -> Unavailable("DATABASE_ACCESS_DENIED", false, true)
        else -> Unavailable("DATABASE_IO_ERROR", false, true)
      }
    }
    if ("${stat.st_dev}:${stat.st_ino}" != registered) return Unavailable("FILE_IDENTITY_MISMATCH", false, true)
    if (!OsConstants.S_ISREG(stat.st_mode)) return Unavailable("DATABASE_INVALID", false, true)
    if (!file.canRead() || !file.canWrite()) return Unavailable("DATABASE_ACCESS_DENIED", false, true)
    try { file.inputStream().use { it.read(ByteArray(SQLITE_HEADER.size)) } } catch (_: IOException) {
      return Unavailable("DATABASE_IO_ERROR", false, true)
    }
    // Same registered file, readable: its content decides (D-1 rules); a SmartFin file that still failed is unexplained.
    return inspect(file)?.let { code -> refusal(pendingIfHot(code)) } ?: Unavailable("DATABASE_OPEN_FAILED", false, true)
  }

  fun classifyOpenFailureForJs(context: Context, attemptId: String): String {
    val error = classifyOpenFailure(context, attemptId)
    return JSONObject().put("status", "refused").put("code", error.code).put("retryable", error.retryable)
      .put("recoveryRequired", error.recoveryRequired).toString()
  }

  /** Capture reads only the active file, and only if it is the generation JavaScript described. */
  fun activeFile(context: Context, expectedGenerationId: String?): File {
    val active = resolve(context, Policy.NO_RECOVERY)
    if (expectedGenerationId != null) check(active.generationId == expectedGenerationId) { "Active generation changed" }
    return active.file
  }
}
