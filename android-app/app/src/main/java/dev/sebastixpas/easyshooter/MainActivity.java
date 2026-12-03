package dev.sebastixpas.easyshooter;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final String HOME = BuildConfig.SERVER_ORIGIN + "/app/";
    private static final String HOST = BuildConfig.SERVER_HOST;
    private FrameLayout root;
    private WebView web;
    private View errorView;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private boolean mainFrameFailed;

    private static boolean isFirstParty(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
                && HOST.equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getUserInfo() == null;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isFirstParty(uri)) return false;
                // Do not launch an external app for iframe loads, scripts or insecure schemes.
                if (request.isForMainFrame() && request.hasGesture()
                        && "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null
                        && uri.getUserInfo() == null) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                    catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, "No hay navegador disponible", Toast.LENGTH_LONG).show(); }
                }
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
                mainFrameFailed = false;
                hideError();
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 400) showError();
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                showError();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreenView != null) { callback.onCustomViewHidden(); return; }
                fullscreenView = view;
                fullscreenCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                web.setVisibility(View.GONE);
                enterImmersive();
            }
            @Override public void onHideCustomView() { exitFullscreen(); }
        });
        // The site owns login, menu, game and session; no native credentials or JS bridge.
        // Nada se carga hasta verificar la versión: sin respuesta válida del servidor no se entra.
        if (state != null && web.restoreState(state) != null) verified = true;   // rotación: ya se verificó en esta sesión
        else verifyThenLoad();
    }

    private volatile boolean verified;

    private void verifyThenLoad() {
        showStatus("Comprobando la versión…", false, null);
        new Thread(() -> {
            VersionGate.Result r = VersionGate.check(BuildConfig.SERVER_ORIGIN, BuildConfig.VERSION_NAME);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                hideError();
                if (r.state == VersionGate.State.READY) { verified = true; web.loadUrl(HOME); return; }
                if (r.state == VersionGate.State.UPDATE_REQUIRED) {
                    showStatus("Actualización obligatoria\nInstalada: " + BuildConfig.VERSION_NAME + " · Mínima: " + r.minimum
                            + (r.latest != null ? " · Última: " + r.latest : "")
                            + (r.downloadUrl == null ? "\nEl servidor aún no ofrece un enlace de descarga." : ""), true, r.downloadUrl);
                } else {
                    showStatus("No se pudo comprobar la versión.\nComprueba tu conexión; el juego no inicia sin verificarla.", true, null);
                }
            });
        }, "version-gate").start();
    }

    private void showStatus(String message, boolean retry, String downloadUrl) {
        hideError();
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(48, 48, 48, 48);
        panel.setBackgroundColor(0xff070b11);
        TextView text = new TextView(this);
        text.setText(message);
        text.setTextColor(0xffe6edf5);
        text.setGravity(Gravity.CENTER);
        text.setTextSize(18);
        panel.addView(text);
        if (downloadUrl != null) {
            Button open = new Button(this);
            open.setText("Descargar actualización");
            open.setOnClickListener(v -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(downloadUrl)).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) { Toast.makeText(this, "No hay navegador disponible", Toast.LENGTH_LONG).show(); }
            });
            panel.addView(open);
        }
        if (retry) {
            Button again = new Button(this);
            again.setText("Reintentar");
            again.setOnClickListener(v -> verifyThenLoad());
            panel.addView(again);
        }
        errorView = panel;
        root.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
    }

    private void showError() {
        if (mainFrameFailed) return;
        mainFrameFailed = true;
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(32, 32, 32, 32);
        panel.setBackgroundColor(0xff101820);
        TextView text = new TextView(this);
        text.setText("No se pudo cargar el juego. Comprueba tu conexión y vuelve a intentarlo.");
        text.setTextColor(0xffffffff);
        text.setGravity(Gravity.CENTER);
        text.setTextSize(18);
        panel.addView(text);
        Button retry = new Button(this);
        retry.setText("Reintentar");
        retry.setOnClickListener(v -> { hideError(); mainFrameFailed = false; if (!verified) verifyThenLoad(); else if (web.getUrl() == null) web.loadUrl(HOME); else web.reload(); });
        panel.addView(retry);
        errorView = panel;
        root.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
    }

    private void hideError() {
        if (errorView != null) { root.removeView(errorView); errorView = null; }
    }

    @SuppressWarnings("deprecation")
    private void enterImmersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @SuppressWarnings("deprecation")
    private void exitFullscreen() {
        if (fullscreenView == null) return;
        root.removeView(fullscreenView);
        fullscreenView = null;
        web.setVisibility(View.VISIBLE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        WebChromeClient.CustomViewCallback callback = fullscreenCallback;
        fullscreenCallback = null;
        if (callback != null) callback.onCustomViewHidden();
    }

    @Override public void onBackPressed() {
        if (fullscreenView != null) exitFullscreen();
        else if (web.canGoBack()) { hideError(); web.goBack(); }
        else super.onBackPressed();
    }
    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }
    @Override protected void onPause() { web.onPause(); CookieManager.getInstance().flush(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() {
        exitFullscreen();
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
