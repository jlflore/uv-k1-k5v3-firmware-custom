package fr.jlambert.k1remote

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import java.util.UUID
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/** Liaison avec la radio : câble USB ou boîtier Bluetooth « K1 Relais ». */
interface RadioLink {
    /** Libellé court affiché dans la barre d'état. */
    val label: String
    fun write(bytes: ByteArray): Boolean
    fun close()
}

/**
 * Liaison Bluetooth LE avec le boîtier « K1 Relais » (ESP32-S3).
 * Le boîtier relaie tel quel le flux USB de la radio (protocole K5Viewer)
 * sur un service de type « Nordic UART ».
 */
@SuppressLint("MissingPermission")
class BleLink(
    private val ctx: Context,
    private val address: String,
    private val onData: (ByteArray, Int) -> Unit,
    /** Appelé (fil principal) : true = radio branchée sur le boîtier. */
    private val onRadio: (Boolean) -> Unit,
    /** Appelé (fil principal) une fois la liaison prête. */
    private val onReady: () -> Unit,
    /** Appelé (fil principal) quand la liaison est perdue ou impossible. */
    private val onLost: (String) -> Unit,
) : RadioLink {
    /** Version du boîtier K1 Relais (« 1.4.1 »…), connue après la lecture de STATE. */
    @Volatile var relayVersion: String? = null

    /** Bits 1 et 2 de STATE (boîtier 1.5+) : écriture des canaux permise / appui sur BOOT attendu. */
    @Volatile var progState = 0
    val progOpen get() = progState and 2 != 0

    /** Le boîtier accepte-t-il l'écriture des canaux (1.5 ou plus) ? */
    val canProgram: Boolean get() {
        val p = relayVersion?.trim()?.split('.')?.map { it.toIntOrNull() ?: 0 } ?: return false
        val major = p.getOrElse(0) { 0 }; val minor = p.getOrElse(1) { 0 }
        return major > 1 || (major == 1 && minor >= 5)
    }

    /** Relit STATE (au cas où ses notifications n'arriveraient pas). */
    fun refreshState() {
        val g = gatt ?: return
        val c = stateChar ?: return
        Thread({ synchronized(writeLock) { runCatching { g.readCharacteristic(c) }; Thread.sleep(200) } }, "k1-ble-state").start()
    }

    /** Demande (true) ou referme (false) l'écriture des canaux ; l'ouverture exige un appui sur BOOT. */
    fun requestProgramming(on: Boolean) = control(byteArrayOf(0x03, (if (on) 1 else 0).toByte()))


    companion object {
        val SERVICE: UUID = UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e")
        val RX: UUID = UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e")   // téléphone -> radio
        val TX: UUID = UUID.fromString("6e400003-b5a3-f393-e0a9-e50e24dcca9e")   // radio -> téléphone
        val STATE: UUID = UUID.fromString("6e400004-b5a3-f393-e0a9-e50e24dcca9e")
        val CTL: UUID = UUID.fromString("6e400005-b5a3-f393-e0a9-e50e24dcca9e")   // commandes du boîtier
        val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        const val NAME = "K1 Relais"
        const val FIND_MS = 12_000L
        /** Le boîtier raccroche lui-même après 15 s sans chiffrement (45 s pendant une association, 90 s avec un code). */
        const val SECURE_MS = 20_000L
        const val BOND_MS = 95_000L

        /** Supprime l'appairage Android avec le boîtier (méthode cachée d'Android). */
        fun forget(ctx: Context, address: String) {
            runCatching {
                val dev = adapter(ctx)?.getRemoteDevice(address) ?: return
                dev.javaClass.getMethod("removeBond").invoke(dev)
            }
        }

        fun adapter(ctx: Context): BluetoothAdapter? =
            (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

        /**
         * Cherche un boîtier pendant [timeoutMs] et rend son adresse (ou null).
         * [done] est appelé sur le fil principal.
         */
        fun scan(ctx: Context, timeoutMs: Long, done: (String?) -> Unit) {
            val scanner = adapter(ctx)?.bluetoothLeScanner ?: run { done(null); return }
            val main = Handler(Looper.getMainLooper())
            var finished = false
            lateinit var cb: ScanCallback
            val finish = { addr: String? ->
                if (!finished) {
                    finished = true
                    runCatching { scanner.stopScan(cb) }
                    main.post { done(addr) }
                }
            }
            cb = object : ScanCallback() {
                override fun onScanResult(type: Int, r: ScanResult) {
                    val name = r.scanRecord?.deviceName ?: r.device.name
                    val hasSvc = r.scanRecord?.serviceUuids?.any { it.uuid == SERVICE } == true
                    if (hasSvc || name == NAME) finish(r.device.address)
                }
                override fun onScanFailed(errorCode: Int) { finish(null) }
            }
            val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
            // Pas de filtre par service : le nom peut arriver sans l'UUID (réponse de scan)
            runCatching { scanner.startScan(emptyList<ScanFilter>(), settings, cb) }
                .onFailure { finish(null); return }
            main.postDelayed({ finish(null) }, timeoutMs)
        }
    }

    override val label = "Bluetooth"

    private val main = Handler(Looper.getMainLooper())
    private var gatt: BluetoothGatt? = null
    private var rx: BluetoothGattCharacteristic? = null
    private var ctl: BluetoothGattCharacteristic? = null
    private var stateChar: BluetoothGattCharacteristic? = null
    /** Le boîtier a confirmé la liaison chiffrée (premier état reçu). */
    @Volatile var secured = false
        private set
    @Volatile private var ready = false
    @Volatile private var closed = false
    @Volatile private var payload = 20
    private val writeLock = Any()
    private val writeDone = Semaphore(0)
    /** Accusé pas encore arrivé d'une écriture dont l'attente est dépassée (protégé par [writeLock]). */
    private var owed = false
    private var owedSince = 0L

    private fun late() { owed = true; owedSince = android.os.SystemClock.elapsedRealtime() }

    /**
     * Avant une écriture : l'accusé en retard de la précédente doit être arrivé. Sinon il validerait la
     * suivante à tort (0.85). Toujours rien : l'écriture est ratée, et après 2 s la liaison est rouverte.
     */
    private fun settled(): Boolean {
        if (owed && !writeDone.tryAcquire(300, TimeUnit.MILLISECONDS)) {
            if (android.os.SystemClock.elapsedRealtime() - owedSince > 2_000) fail("Le boîtier ne répond plus")
            return false
        }
        owed = false
        writeDone.drainPermits()
        return true
    }
    private val descDone = Semaphore(0)
    @Volatile private var lastWriteStatus = BluetoothGatt.GATT_SUCCESS
    @Volatile private var lastDescStatus = BluetoothGatt.GATT_SUCCESS

    @Volatile private var deadline = 0L
    @Volatile private var found = false
    /** Radio branchée au boîtier, d'après le dernier STATE. */
    @Volatile private var lastRadio = false
    /** Premier STATE reçu : lisible seulement une fois la liaison chiffrée, il prouve que le boîtier accepte les commandes. */
    private val stateSeen = java.util.concurrent.CountDownLatch(1)

    fun open() {
        val dev: BluetoothDevice = adapter(ctx)?.getRemoteDevice(address) ?: run {
            onLost("Bluetooth indisponible"); return
        }
        gatt = if (Build.VERSION.SDK_INT >= 23)
            dev.connectGatt(ctx, false, callback, BluetoothDevice.TRANSPORT_LE)
        else dev.connectGatt(ctx, false, callback)
        // Chaque étape a son délai (0.97) : 12 s pour trouver le boîtier, puis celui de la liaison chiffrée, puis celui de l'association
        deadline = android.os.SystemClock.elapsedRealtime() + FIND_MS
        main.postDelayed(object : Runnable {
            override fun run() {
                if (ready || closed) return
                if (android.os.SystemClock.elapsedRealtime() > deadline) fail(if (found) "Le boîtier refuse la liaison (association à refaire ?)" else "Boîtier introuvable") else main.postDelayed(this, 500)
            }
        }, 500)
    }

    private fun fail(msg: String) {
        if (closed) return
        close()
        main.post { onLost(msg) }
    }

    private val callback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH)
                if (!g.requestMtu(247)) g.discoverServices()
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                fail(if (ready) "Boîtier Bluetooth perdu" else "Connexion au boîtier impossible")
            }
        }

        override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
            if (status == BluetoothGatt.GATT_SUCCESS) payload = (mtu - 3).coerceIn(20, 244)
            g.discoverServices()
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            val svc = g.getService(SERVICE) ?: run { fail("Ce n'est pas un boîtier K1 Relais"); return }
            rx = svc.getCharacteristic(RX)
            ctl = svc.getCharacteristic(CTL)
            val tx = svc.getCharacteristic(TX)
            val st = svc.getCharacteristic(STATE)
            stateChar = st
            if (rx == null || tx == null) { fail("Boîtier K1 Relais incomplet"); return }
            found = true; val from = android.os.SystemClock.elapsedRealtime(); deadline = from + SECURE_MS
            // Les opérations GATT doivent se suivre : on les enchaîne hors du fil Bluetooth
            Thread({
                // Association en cours : l'utilisateur répond peut-être encore à la demande du téléphone
                fun bonding() = runCatching { g.device.bondState == BluetoothDevice.BOND_BONDING }.getOrDefault(false)
                fun patient() { while (!closed && bonding() && android.os.SystemClock.elapsedRealtime() - from < BOND_MS) { deadline = android.os.SystemClock.elapsedRealtime() + SECURE_MS; Thread.sleep(300) } }
                patient()
                // La liaison n'est déclarée prête que si le flux de la radio est réellement ouvert
                if (!enableNotify(g, tx)) { patient() }
                if (!enableNotify(g, tx)) { fail("Le boîtier refuse la liaison (association à refaire ?)"); return@Thread }
                // STATE lu même si ses notifications sont refusées (version du boîtier, autorisation BOOT)
                if (st != null) {
                    enableNotify(g, st)
                    // Prêt seulement quand STATE est vraiment arrivé (0.97) : avant, les premières commandes pouvaient partir trop tôt
                    while (!closed && stateSeen.count > 0) { g.readCharacteristic(st); if (stateSeen.await(1200, TimeUnit.MILLISECONDS)) break; patient() }
                    if (closed) return@Thread
                }
                ready = true
                main.post { onReady(); onRadio(lastRadio) }
            }, "k1-ble-setup").start()
        }

        private fun handle(c: BluetoothGattCharacteristic, value: ByteArray) {
            when (c.uuid) {
                TX -> if (value.isNotEmpty()) onData(value, value.size)
                STATE -> if (value.isNotEmpty()) {
                    // STATE n'est lisible qu'une fois la liaison chiffrée (permission côté boîtier) ;
                    // on le recoupe avec l'état d'association Android.
                    secured = runCatching { gatt?.device?.bondState == android.bluetooth.BluetoothDevice.BOND_BONDED }.getOrDefault(false)
                    // Lecture de STATE : « état + version du boîtier » (ex. 1.5) ; notification : 1 octet
                    if (value.size > 1) relayVersion = String(value, 1, value.size - 1)
                    progState = value[0].toInt() and 6
                    val radio = value[0].toInt() and 1 == 1
                    lastRadio = radio
                    if (ready) main.post { onRadio(radio) }        // avant « prêt », l'écran principal ne connaît pas encore cette liaison
                    stateSeen.countDown()
                }
            }
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) =
            handle(c, value)

        @Deprecated("Android < 13")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT < 33) handle(c, c.value ?: return)
        }

        override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
            if (status == BluetoothGatt.GATT_SUCCESS) handle(c, value)
        }

        @Deprecated("Android < 13")
        override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
            if (Build.VERSION.SDK_INT < 33 && status == BluetoothGatt.GATT_SUCCESS) handle(c, c.value ?: return)
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
            lastWriteStatus = status   // GATT_SUCCESS = 0 ; tout autre statut fait échouer write()
            writeDone.release()
        }

        override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
            lastDescStatus = status
            descDone.release()
        }
    }

    @Suppress("DEPRECATION")
    /** Active les notifications ; faux si le boîtier ne les a pas acceptées (refus, chiffrement, délai). */
    private fun enableNotify(g: BluetoothGatt, c: BluetoothGattCharacteristic): Boolean {
        if (!g.setCharacteristicNotification(c, true)) return false
        val d = c.getDescriptor(CCCD) ?: return false
        val v = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        for (attempt in 0 until 3) {
            descDone.drainPermits()
            lastDescStatus = -1
            val ok = if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(d, v) == 0
                     else { @Suppress("DEPRECATION") run { d.value = v; g.writeDescriptor(d) } }
            if (ok && descDone.tryAcquire(2, TimeUnit.SECONDS) && lastDescStatus == BluetoothGatt.GATT_SUCCESS) return true
            Thread.sleep(150)   // pile occupée ou chiffrement en cours de mise en place : on réessaie
        }
        return false
    }

    /** Envoie vers la radio, découpé à la taille d'un paquet Bluetooth. Bloquant, à appeler hors fil principal. */
    @Suppress("DEPRECATION")
    override fun write(bytes: ByteArray): Boolean {
        val g = gatt ?: return false
        val c = rx ?: return false
        if (!ready) return false
        // PTT : écriture avec réponse. Le boîtier confirme qu'il a pris l'ordre, ou le refuse (0.85)
        val type = if (K5ViewerProtocol.isPtt(bytes)) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                   else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        synchronized(writeLock) {
            var off = 0
            while (off < bytes.size) {
                val n = minOf(payload, bytes.size - off)
                val chunk = bytes.copyOfRange(off, off + n)
                var sent = false
                for (attempt in 0 until 5) {
                    if (!settled()) return false
                    lastWriteStatus = BluetoothGatt.GATT_SUCCESS
                    sent = if (Build.VERSION.SDK_INT >= 33) {
                        g.writeCharacteristic(c, chunk, type) == 0
                    } else {
                        c.writeType = type
                        c.value = chunk
                        g.writeCharacteristic(c)
                    }
                    if (sent) break
                    Thread.sleep(15)   // pile Bluetooth occupée : on réessaie
                }
                if (!sent) return false
                // Pas d'accusé de la pile Bluetooth en 300 ms : l'écriture est considérée comme ratée
                if (!writeDone.tryAcquire(300, TimeUnit.MILLISECONDS)) { late(); return false }
                if (lastWriteStatus != BluetoothGatt.GATT_SUCCESS) return false
                off += n
            }
        }
        return true
    }

    /** Intensité de la lumière du boîtier : 0 éteinte, 1 faible, 2 normale. */
    fun setLed(level: Int, done: (Boolean) -> Unit = {}) = control(byteArrayOf(0x01, level.coerceIn(0, 2).toByte()), done)

    /** Veille du boîtier après [minutes] sans radio (0 = jamais). Ignoré par les boîtiers 1.0/1.1. */
    fun setSleep(minutes: Int, done: (Boolean) -> Unit = {}) = control(byteArrayOf(0x02, minutes.coerceIn(0, 240).toByte()), done)

    /** Dernière demande de chaque commande du boîtier (lumière, veille, programmation) : seule la plus récente compte. */
    private val controlSeq = java.util.concurrent.atomic.AtomicIntegerArray(8)

    /**
     * Commande du boîtier, renvoyée jusqu'à ce qu'il l'accepte (0.85.1). Avant, elle partait une seule fois :
     * à la connexion, la liaison lit encore l'état du boîtier et la commande était perdue.
     */
    @Suppress("DEPRECATION")
    private fun control(v: ByteArray, answer: (Boolean) -> Unit = {}) {
        val g = gatt; val c = ctl
        if (g == null || c == null) { answer(false); return }
        val op = v[0].toInt() and 7
        val seq = controlSeq.incrementAndGet(op)
        Thread({
            for (attempt in 0 until 20) {
                if (closed || controlSeq.get(op) != seq) { answer(false); return@Thread }
                val done = synchronized(writeLock) {
                    if (!settled()) false else {
                        lastWriteStatus = BluetoothGatt.GATT_SUCCESS
                        val ok = if (Build.VERSION.SDK_INT >= 33)
                            g.writeCharacteristic(c, v, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == 0
                        else { c.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT; c.value = v; g.writeCharacteristic(c) }
                        if (!ok) false
                        else if (!writeDone.tryAcquire(1, TimeUnit.SECONDS)) { late(); false }
                        else lastWriteStatus == BluetoothGatt.GATT_SUCCESS
                    }
                }
                if (done) { answer(true); return@Thread }
                Thread.sleep(100)                 // hors du verrou : le PTT garde la priorité
            }
            Journal.add("Boîtier : commande ${v[0]} non acceptée"); answer(false)
        }, "k1-ble-led").start()
    }

    override fun close() {
        closed = true
        ready = false
        gatt?.let { g -> runCatching { g.disconnect() }; runCatching { g.close() } }
        gatt = null
    }
}
