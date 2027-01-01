package fr.jlambert.k1remote

import android.content.Context
import android.content.pm.PackageManager

/** Empreinte du certificat de l'APK installé (0.95) : deux APK de même empreinte s'installent l'un sur l'autre. Ce n'est pas un secret. */
object Signature {
    fun sha256(ctx: Context): String? = runCatching {
        @Suppress("DEPRECATION", "PackageManagerGetSignatures")
        val s = ctx.packageManager.getPackageInfo(ctx.packageName, PackageManager.GET_SIGNATURES).signatures!!.first()
        java.security.MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02X".format(it) }
    }.getOrNull()

    fun short(ctx: Context) = sha256(ctx)?.take(8)
}
