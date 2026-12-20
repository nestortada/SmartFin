package com.smartfin

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class SmartFinNativePackage : ReactPackage {
  override fun createNativeModules(
      reactContext: ReactApplicationContext
  ): List<NativeModule> =
      listOf(
          SmartFinDriveBackupModule(reactContext),
          SmartFinDatabaseLifecycleModule(reactContext),
          SmartFinSecurityModule(reactContext),
          SmartFinSecretsModule(reactContext),
          SmartFinSubscriptionRemindersModule(reactContext),
      )

  override fun createViewManagers(
      reactContext: ReactApplicationContext
  ): List<ViewManager<in Nothing, in Nothing>> = emptyList()
}
