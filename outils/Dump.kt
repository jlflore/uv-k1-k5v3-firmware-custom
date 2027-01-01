import fr.jlambert.k1remote.*
fun q(s:String)="\""+s.replace("\\","\\\\").replace("\"","\\\"")+"\""
fun kind(k:RadioMenu.Kind)=when(k){ is RadioMenu.Kind.Choice->"{\"c\":["+k.options.joinToString(","){"[${it.first},${q(it.second)}]"}+"]}"; RadioMenu.Kind.Switch->"{\"s\":1}"; is RadioMenu.Kind.Range->"{\"r\":[${k.min},${k.max}]}"; is RadioMenu.Kind.ChannelNumber->"{\"n\":${k.none}}" }
fun main(){
 val ms=listOf(RadioModel.K10PRO,RadioModel.K1)
 val pool=LinkedHashMap<String,Int>(); fun ref(s:String)=pool.getOrPut(s){pool.size}
 val sec=RadioMenu.SECTIONS.joinToString(",\n"){s-> "{\"id\":${q(s.id)},\"name\":${q(s.name)},\"sum\":${q(s.summary)},\"icon\":${q(s.icon)},\"set\":["+s.settings.joinToString(","){x-> val on=ms.map{x.on(it)}
  "\n {\"p\":${x.pos},\"name\":${q(x.name)},\"radio\":${q(x.radio)},\"help\":${q(x.help)}"+(if(x.line)",\"line\":1" else "")+(x.warning?.let{",\"warn\":${q(it)}"}?:"")+",\"num\":["+ms.mapIndexed{i,m->if(on[i])RadioMenu.number(x.pos,m).toString() else "null"}.joinToString(",")+"],\"k\":["+ms.mapIndexed{i,m->if(on[i])ref(kind(x.kind(m))).toString() else "null"}.joinToString(",")+"]}"}+"]}"}
 println("{\"kinds\":["+pool.keys.joinToString(",\n")+"],\n\"sections\":["+sec+"],\n\"powers\":["+ms.joinToString(","){m->"["+RadioMenu.powers(m).joinToString(","){q(it)}+"]"}+"]}")
}
