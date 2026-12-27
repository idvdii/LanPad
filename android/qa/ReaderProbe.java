package cn.lanpad.mobile;

/** Included only in the separately named reader test APK on API 28+. */
public final class ReaderProbe extends android.app.Application {
    @Override public void onCreate() {
        super.onCreate();
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            android.webkit.WebView.disableWebView();
        }
    }
}
