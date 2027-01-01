package fr.jlambert.k1remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PageRulesTest {
    @Test fun seulsLesFichiersDeLaPageSontServis() {
        assertEquals("page/index.html", PageRules.asset(PageRules.HOST, "/index.html")); assertEquals("page/appli.js", PageRules.asset(PageRules.HOST, "/appli.js"))
        for (p in listOf("/../aide.html", "/%2e%2e/aide.html", "/sous/appli.js", "/appli.js.map", "/", "", null)) assertNull(p ?: "null", PageRules.asset(PageRules.HOST, p))
        assertNull(PageRules.asset("exemple.fr", "/index.html"))
    }
    @Test fun unSeulServeurExterieur() { assertTrue(PageRules.allowed("data.geopf.fr")); for (h in listOf("geopf.fr", "data.geopf.fr.exemple.com", null, "")) assertFalse(PageRules.allowed(h)) }
    @Test fun types() { assertEquals("text/html", PageRules.mime("page/index.html")); assertEquals("application/javascript", PageRules.mime("page/a.js")); assertEquals("text/css", PageRules.mime("page/style.css")) }
    @Test fun nomsDeFichiers() { assertEquals("Samedi été.k1r", PageRules.fileName("Samedi été.k1r")); assertEquals("_.._x.k1r", PageRules.fileName("/../x.k1r")); assertEquals("fichier", PageRules.fileName("..")) }
}
