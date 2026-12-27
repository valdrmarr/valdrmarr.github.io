import com.android.apksig.*;
import com.android.apksig.apk.ApkUtils;
import com.android.apksig.util.DataSources;
import java.io.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.security.interfaces.RSAPrivateKey;
import java.util.*;
import java.util.zip.*;

/** Run only via approve-direct.py in a fresh local directory. Stdin is the private ZIP. */
public final class ApproveDirect {
    static final Path BASE = Path.of("base.apk"), SOURCE = Path.of("candidate.apk");
    static final Path SIGNED = Path.of("signed.apk"), CHECK = Path.of("rebuilt.apk");
    static final String APP = "io.github.valdrmarr.ironjoker.direct";

    static void check(boolean ok) {
        if (!ok) throw new IllegalArgumentException();
    }
    static long version(Path apk) throws Exception {
        try (var f = new RandomAccessFile(apk.toFile(),"r")) {
            var m = ApkUtils.getAndroidManifest(DataSources.asDataSource(f));
            check(APP.equals(ApkUtils.getPackageNameFromBinaryAndroidManifest(m.duplicate())));
            check(!ApkUtils.getDebuggableFromBinaryAndroidManifest(m.duplicate()));
            return ApkUtils.getLongVersionCodeFromBinaryAndroidManifest(m.duplicate());
        }
    }
    static RSAPrivateKey readKey(X509Certificate cert) throws Exception {
        byte[] store = null, text = null;
        char[] pass = null;
        CharBuffer decoded = null;
        try (var zip = new ZipInputStream(System.in)) {
            int count = 0, budget = 8 << 20;
            for (ZipEntry e; (e=zip.getNextEntry())!=null;) {
                check(++count <= 128);
                String name = e.getName();
                name = name.substring(name.lastIndexOf('/')+1);
                byte[] data = zip.readNBytes(budget + 1);
                budget -= data.length;
                check(budget >= 0);
                if (name.equals("direct.p12")) {
                    check(store == null);
                    store = data;
                } else if (name.equals("direct.pass")) {
                    check(text == null);
                    text = data;
                } else Arrays.fill(data,(byte)0);
            }
            check(store!=null && store.length>0 && text!=null && text.length>0 && text.length<=4096);
            decoded = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(text));
            int n = decoded.remaining();
            if (n>0 && decoded.get(n-1)=='\n') n--;
            if (n>0 && decoded.get(n-1)=='\r') n--;
            check(n>0);
            pass = new char[n];
            decoded.get(pass);
            KeyStore ks = KeyStore.getInstance("PKCS12");
            ks.load(new ByteArrayInputStream(store),pass);
            for (String alias : Collections.list(ks.aliases())) {
                if (ks.isKeyEntry(alias) && cert.equals(ks.getCertificate(alias)))
                    return (RSAPrivateKey)ks.getKey(alias,pass);
            }
            throw new InvalidKeyException();
        } finally {
            if (store!=null) Arrays.fill(store,(byte)0);
            if (text!=null) Arrays.fill(text,(byte)0);
            if (pass!=null) Arrays.fill(pass,'\0');
            if (decoded!=null && decoded.hasArray()) Arrays.fill(decoded.array(),'\0');
        }
    }
    public static void main(String... args) {
        int phase = 1;
        try {
            check(Runtime.version().feature()==21 && args.length==2);
            check(System.getenv("CI")==null && System.getenv("GITHUB_ACTIONS")==null);
            check(Detached.hash(BASE).equals(args[0]) && Detached.hash(SOURCE).equals(args[1]));
            var cert = Detached.verify(BASE);
            check(version(SOURCE)>version(BASE));
            try (var f = new RandomAccessFile(SOURCE.toFile(),"r")) {
                try {
                    ApkUtils.findApkSigningBlock(DataSources.asDataSource(f));
                    throw new IllegalArgumentException();
                } catch (com.android.apksig.apk.ApkSigningBlockNotFoundException expected) {}
            }
            phase = 2;
            var config = new ApkSigner.SignerConfig.Builder("IronJoker",
                    new KeyConfig.Jca(readKey(cert)), List.of(cert)).build();
            phase = 3;
            new ApkSigner.Builder(List.of(config)).setInputApk(SOURCE.toFile()).setOutputApk(SIGNED.toFile())
                    .setV1SigningEnabled(false).setV2SigningEnabled(true)
                    .setV3SigningEnabled(true).setV4SigningEnabled(false).build().sign();
            String hash = Detached.hash(SIGNED);
            phase = 4;
            Detached.main("export", BASE.toString(), SOURCE.toString(), args[1], "approval.txt", SIGNED.toString(), hash);
            Detached.main("assemble", BASE.toString(), SOURCE.toString(), args[1], "approval.txt", CHECK.toString(), hash);
            check(Files.mismatch(SIGNED,CHECK)==-1);
        } catch (Exception e) {
            // Never display an exception potentially containing private material.
            System.exit(20+phase);
        }
    }
}
