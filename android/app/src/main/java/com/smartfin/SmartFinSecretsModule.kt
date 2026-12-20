package com.smartfin

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.security.InvalidAlgorithmParameterException
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// D-G3 (fase 3): the user's Gemini key, AES-GCM encrypted with a Keystore key of its own.
// Separate alias and preferences file from the PIN module, so clearing one never touches the other.
// The key is never logged, and errors sent to JS never carry it or the underlying exception.
class SmartFinSecretsModule(
    reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {
  private val preferences =
      reactContext.getSharedPreferences("smartfin_secrets", Context.MODE_PRIVATE)

  override fun getName(): String = "SmartFinSecrets"

  @ReactMethod
  fun saveGeminiApiKey(value: String, promise: Promise) {
    // Same rule as the TS bridge (normalizeGeminiApiKey): no whitespace anywhere, at most 256 characters.
    if (value.isEmpty() || value.any { it.isWhitespace() } || value.length > MAX_KEY_LENGTH) {
      promise.reject("INVALID_KEY", "La clave de Gemini no es válida.")
      return
    }
    try {
      if (!preferences.edit().putString(GEMINI_ENTRY, encrypt(value)).commit()) {
        throw IllegalStateException()
      }
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("SECURE_STORAGE_ERROR", "No se pudo guardar la clave de Gemini.")
    }
  }

  @ReactMethod
  fun hasGeminiApiKey(promise: Promise) {
    try {
      promise.resolve(readGeminiApiKey() != null)
    } catch (error: Exception) {
      promise.reject("SECURE_STORAGE_ERROR", "No se pudo leer la clave de Gemini.")
    }
  }

  @ReactMethod
  fun getGeminiApiKey(promise: Promise) {
    try {
      promise.resolve(readGeminiApiKey())
    } catch (error: Exception) {
      promise.reject("SECURE_STORAGE_ERROR", "No se pudo leer la clave de Gemini.")
    }
  }

  @ReactMethod
  fun clearGeminiApiKey(promise: Promise) {
    try {
      if (!preferences.edit().remove(GEMINI_ENTRY).commit()) throw IllegalStateException()
      // Also drop the Keystore key, so a key that became unusable cannot block saving a new one.
      loadKeyStore().deleteEntry(KEY_ALIAS)
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("SECURE_STORAGE_ERROR", "No se pudo quitar la clave de Gemini.")
    }
  }

  // An entry that cannot be decrypted (bad tag, missing Keystore key, bad IV or format) is removed
  // and read as "no key". Other errors (a Keystore that is momentarily unavailable) propagate.
  // The key requires no user authentication, so it is not invalidated by lock-screen changes.
  private fun readGeminiApiKey(): String? {
    val stored = preferences.getString(GEMINI_ENTRY, null) ?: return null
    return try {
      decrypt(stored)
    } catch (error: Exception) {
      if (!isUnrecoverable(error)) throw error
      // Remove only the entry that failed, never one saved in between.
      if (preferences.getString(GEMINI_ENTRY, null) == stored) preferences.edit().remove(GEMINI_ENTRY).commit()
      null
    }
  }

  private fun isUnrecoverable(error: Exception): Boolean =
      error is AEADBadTagException ||
          error is MissingKeyException ||
          error is InvalidAlgorithmParameterException ||
          error is IllegalArgumentException

  private fun encrypt(value: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
    val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
    return "${encode(cipher.iv)}:${encode(encrypted)}"
  }

  private fun decrypt(value: String): String {
    val parts = value.split(":")
    if (parts.size != 2) throw IllegalArgumentException()
    val key = loadKeyStore().getKey(KEY_ALIAS, null) as? SecretKey ?: throw MissingKeyException()
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, decode(parts[0])))
    return String(cipher.doFinal(decode(parts[1])), Charsets.UTF_8)
  }

  private fun getOrCreateSecretKey(): SecretKey {
    (loadKeyStore().getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    val keyGenerator =
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    keyGenerator.init(
        KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build())
    return keyGenerator.generateKey()
  }

  private fun loadKeyStore(): KeyStore =
      KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun encode(value: ByteArray): String = Base64.encodeToString(value, Base64.NO_WRAP)

  private fun decode(value: String): ByteArray = Base64.decode(value, Base64.NO_WRAP)

  private class MissingKeyException : Exception()

  companion object {
    private const val KEY_ALIAS = "smartfin_secrets_key"
    private const val GEMINI_ENTRY = "gemini_api_key"
    private const val MAX_KEY_LENGTH = 256
  }
}
