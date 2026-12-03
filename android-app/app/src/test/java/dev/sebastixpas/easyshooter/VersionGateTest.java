package dev.sebastixpas.easyshooter;

import static org.junit.Assert.*;
import org.junit.Test;

public class VersionGateTest {
    @Test public void comparaNumericamente() {
        assertEquals(Integer.valueOf(1), VersionGate.compare("1.10.0", "1.9.0"));
        assertEquals(Integer.valueOf(0), VersionGate.compare("1.4.0", "1.4.0"));
        assertEquals(Integer.valueOf(-1), VersionGate.compare("1.3.9", "1.4.0"));
    }
    @Test public void rechazaVersionesInvalidas() {
        for (String bad : new String[] {"1.4", "v1.4.0", "1.4.0-beta", "", null, "1.4.0.1"}) assertNull(bad, VersionGate.compare(bad, "1.4.0"));
    }
    @Test public void listoSiLaInstaladaCumpleElMinimoAunqueExistaUnaNueva() {
        assertEquals(VersionGate.State.READY, VersionGate.evaluate("1.3.0", "1.1.0", "1.4.0", null).state);
    }
    @Test public void actualizacionObligatoriaSiEsMenorQueElMinimo() {
        VersionGate.Result r = VersionGate.evaluate("1.0.0", "1.1.0", "1.4.0", "https://github.com/x/y.apk");
        assertEquals(VersionGate.State.UPDATE_REQUIRED, r.state);
        assertEquals("https://github.com/x/y.apk", r.downloadUrl);
    }
    @Test public void fallaCerradoConManifiestoInconsistente() {
        assertEquals(VersionGate.State.UNAVAILABLE, VersionGate.evaluate("9.9.9", "x", "1.0.0", null).state);
        assertEquals(VersionGate.State.UNAVAILABLE, VersionGate.evaluate("9.9.9", "2.0.0", "1.0.0", null).state);
        assertEquals(VersionGate.State.UNAVAILABLE, VersionGate.evaluate(null, "1.0.0", "1.0.0", null).state);
    }
    @Test public void soloEnlacesHttpsSinCredenciales() {
        assertNotNull(VersionGate.safeUrl("https://github.com/a/b.apk"));
        for (String bad : new String[] {"http://x.com/a", "javascript:alert(1)", "file:///etc/passwd", "https://u:p@x.com/a", "https://x.com/a b", "", null, "intent://x#Intent;end"})
            assertNull(String.valueOf(bad), VersionGate.safeUrl(bad));
    }
}
