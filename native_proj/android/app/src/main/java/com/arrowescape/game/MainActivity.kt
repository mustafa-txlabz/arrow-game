package com.arrowescape.game
import expo.modules.splashscreen.SplashScreenManager

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    // setTheme(R.style.AppTheme);
    // @generated begin expo-splashscreen - expo prebuild (DO NOT MODIFY) sync-f3ff59a738c56c9a6119210cb55f0b613eb8b6af
    SplashScreenManager.registerOnActivity(this)
    // @generated end expo-splashscreen
    super.onCreate(null)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
   * Called when JS confirms a double-back exit from the Home screen via BackHandler.exitApp().
   * Finishes the Activity & removes the task, then terminates the process after lifecycle
   * teardown so reopening the app performs a genuine cold start with the native Splash Screen.
   */
  override fun invokeDefaultOnBackPressed() {
    try {
      finishAffinity()
      finishAndRemoveTask()
    } catch (_: Throwable) {
      finish()
    }
    Handler(Looper.getMainLooper()).postDelayed({
      Process.killProcess(Process.myPid())
    }, 150)
  }
}
