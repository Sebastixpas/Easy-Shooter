package dev.sebastixpas.easyshooter;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Comprueba contra el servidor si esta versión puede iniciar. Falla cerrado: sin respuesta válida no se entra. */
final class VersionGate {
    enum State { READY, UPDATE_REQUIRED, UNAVAILABLE }

    static final class Result {
        final State state; final String minimum, latest, downloadUrl;
        Result(State state, String minimum, String latest, String downloadUrl) {
            this.state = state; this.minimum = minimum; this.latest = latest; this.downloadUrl = downloadUrl;
        }
    }

    private static final Pattern VERSION = Pattern.compile("^(?:[0-9]|[1-9][0-9]{1,2}|1[0-9]{3}|20[0-9]{2}|21[0-3][0-9]|214[0-6])\\.(?:[0-9]|[1-9][0-9]{1,2})\\.(?:[0-9]|[1-9][0-9]{1,2})$");

    /** -1, 0, 1 o null si alguna versión no es válida. */
    static Integer compare(String a, String b) {
        if (a == null || b == null || !VERSION.matcher(a).matches() || !VERSION.matcher(b).matches()) return null;
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < 3; i++) {
            int c = Integer.compare(Integer.parseInt(x[i]), Integer.parseInt(y[i]));
            if (c != 0) return c;
        }
        return 0;
    }

    /** Solo https, sin credenciales; el enlace se abre únicamente cuando el usuario lo pulsa. */
    static String safeUrl(String value) {
        if (value == null || value.length() > 2048 || !value.startsWith("https://") || value.matches(".*[\\s\\\\].*")) return null;
        try {
            java.net.URI u = new java.net.URI(value);
            return "https".equals(u.getScheme()) && u.getUserInfo() == null && u.getHost() != null ? u.toString() : null;
        } catch (Exception e) { return null; }
    }

    static Result evaluate(String installed, String minimum, String latest, String download) {
        Integer vsMin = compare(installed, minimum), latestVsMin = compare(latest, minimum);
        if (vsMin == null || latestVsMin == null || latestVsMin < 0) return new Result(State.UNAVAILABLE, null, null, null);
        if (vsMin >= 0) return new Result(State.READY, minimum, latest, null);
        return new Result(State.UPDATE_REQUIRED, minimum, latest, safeUrl(download));
    }

    private static String field(String json, String name) {
        Matcher m = Pattern.compile("\"" + name + "\"\\s*:\\s*(null|\"([^\"\\\\]*)\")").matcher(json);
        return m.find() ? m.group(2) : null;
    }

    /** Bloquea: llamar siempre fuera del hilo principal. */
    static Result check(String origin, String installed) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(origin + "/api/client-version?platform=android").openConnection();
            c.setConnectTimeout(8000); c.setReadTimeout(8000); c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Accept", "application/json");
            if (c.getResponseCode() != 200) return new Result(State.UNAVAILABLE, null, null, null);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = new BufferedInputStream(c.getInputStream())) {
                byte[] buf = new byte[1024]; int n;
                while ((n = in.read(buf)) > 0 && out.size() < 8192) out.write(buf, 0, n);
            }
            String json = out.toString(StandardCharsets.UTF_8.name());
            return evaluate(installed, field(json, "minimumVersion"), field(json, "latestVersion"), field(json, "downloadUrl"));
        } catch (Exception e) {
            return new Result(State.UNAVAILABLE, null, null, null);
        } finally { if (c != null) c.disconnect(); }
    }
}
