import fr.jlambert.k1remote.*
// Bibliothèque de canaux de la page, produite depuis ChannelLibrary.kt de l'appli Android : une seule source.
private fun j(s:String?)=if(s==null) "null" else "\""+s.replace("\\","\\\\").replace("\"","\\\"")+"\""
fun main(){ println("// Produit depuis ChannelLibrary.kt de l'appli Android (outils/DumpLib.kt) : mêmes listes, mêmes sources. Ne pas modifier à la main.\nconst BIB = ["+ChannelLibrary.PRESETS.joinToString(",\n"){p->
 "{\"title\":${j(p.title)},\"source\":${j(p.source)},\"warn\":${j(p.warning)},\"ch\":["+p.channels.joinToString(","){c->"\n {\"name\":${j(c.name)},\"hz\":${c.rxHz},\"mode\":${c.mode},\"narrow\":${c.narrow},\"step\":${c.stepIdx},\"power\":${c.power},\"rxOnly\":${c.rxOnly},\"rx\":${j(c.rxTone)},\"tx\":${j(c.txTone)}}"}+"]}"}+"];") }
