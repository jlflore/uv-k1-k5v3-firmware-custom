import fr.jlambert.k1remote.*
fun main(a:Array<String>){ val p=a.map{it.trim().split(" ").map{x->x.toInt(16).toByte()}.toByteArray()}
 val s=(RadioStatus.decode(p[0]) as RadioStatus.Result.Ok).snapshot; println(Board.line(s.a,RadioModel.K10PRO).let{listOf(it.freq,it.where,it.power,it.rxTone,it.width,it.mode,it.list)}); println(listOf(s.dualWatch,s.battery,s.signalDbm,s.signalLine,s.bank))
 val f=Spectrum.decode(p[1])!!; println(listOf(f.levels.size,f.startHz,f.stepHz,f.peakHz,f.thresholdDbm,f.levels.filterNotNull().maxOrNull()))
 val r=p[2]; val m=RadioMemory(ByteArray(RadioMemory.SIZE){-1},"",0,""); HotChannels.store(m,0,r); println(m.channel(0)!!.let{listOf(it.name,it.rxHz,it.power,it.narrow,it.rxTone,it.txTone,it.scanList,it.mode)})
 val e=m.edit(m.channel(0)!!); m.setChannel(0,e); println("même fiche réécrite par l'appli : "+HotChannels.record(m,0).contentEquals(r)) }
