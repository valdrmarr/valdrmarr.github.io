import com.android.apksig.*;
import com.android.apksig.apk.ApkUtils;
import com.android.apksig.kms.KmsSignerEngineProvider;
import com.android.apksig.util.DataSources;
import java.io.*;
import java.nio.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.security.spec.AlgorithmParameterSpec;
import java.util.*;

/** Single-use offline RSA signature responses for Android APK v2/v3. No private keys. */
public final class Detached implements KmsSignerEngineProvider {
    private static final String CERT = "c912485ed06003bfc1e7006f5b9949495872dc889a42691d3e9c0a86e528df87";
    private static final String APP = "io.github.valdrmarr.ironjoker.direct";
    private static final int V2 = 0x7109871a, V3 = 0xf05368c0;
    private static final Map<String, byte[]> responses = new HashMap<>();
    private static X509Certificate signer;
    private static String candidate;
    private static void require(boolean ok, String message) {
        if (!ok) throw new IllegalArgumentException(message);
    }
    static String sha(byte[] data) {
        return HexFormat.of().formatHex(ApkUtils.computeSha256DigestBytes(data));
    }
    static String hash(Path path) throws Exception {
        return sha(Files.readAllBytes(path));
    }
    static X509Certificate verify(Path path) throws Exception {
        var v = new ApkVerifier.Builder(path.toFile()).build().verify();
        require(v.isVerified() && v.isVerifiedUsingV2Scheme() && v.isVerifiedUsingV3Scheme()
                && v.getV2SchemeSigners().size()==1 && v.getV3SchemeSigners().size()==1
                && v.getSignerCertificates().size()==1, "Expected one Android v2+v3 signer");
        var cert = v.getSignerCertificates().get(0);
        require(sha(cert.getEncoded()).equals(CERT)
                && cert.equals(v.getV2SchemeSigners().get(0).getCertificate())
                && cert.equals(v.getV3SchemeSigners().get(0).getCertificate()), "Wrong certificate");
        try (var f = new RandomAccessFile(path.toFile(), "r")) {
            var manifest = ApkUtils.getAndroidManifest(DataSources.asDataSource(f));
            require(APP.equals(ApkUtils.getPackageNameFromBinaryAndroidManifest(manifest)), "Wrong package");
        }
        return cert;
    }

    // Use the public Android length-prefixed APK signing block format, never APK file offsets.
    static ByteBuffer take(ByteBuffer b, int n) {
        var result = b.slice(b.position(), n).order(ByteOrder.LITTLE_ENDIAN);
        b.position(b.position()+n);
        return result;
    }
    static ByteBuffer field(ByteBuffer b) { return take(b, b.getInt()); }
    static byte[] bytes(ByteBuffer b) {
        byte[] out = new byte[b.remaining()];
        b.get(out);
        return out;
    }
    static String response(ByteBuffer scheme, int id) throws Exception {
        var signers = field(scheme);
        var one = field(signers);
        require(!signers.hasRemaining() && !scheme.hasRemaining(), "Invalid signer count");
        byte[] payload = bytes(field(one));
        if (id==V3) { one.getInt(); one.getInt(); } // min/max SDK
        var signatures = field(one);
        var item = field(signatures);
        require(item.getInt()==0x0103 && !signatures.hasRemaining(), "Expected RSA SHA-256");
        var sig = bytes(field(item));
        require(!item.hasRemaining() && valid(payload, sig), "Invalid detached signature");
        return sha(payload) + " " + Base64.getEncoder().encodeToString(sig);
    }
    static void export(Path signed, Path output) throws Exception {
        verify(signed);
        var records = new HashMap<Integer,String>();
        try (var f = new RandomAccessFile(signed.toFile(), "r")) {
            var block = ApkUtils.findApkSigningBlock(DataSources.asDataSource(f)).getContents();
            require(block.size() <= 65536, "Unexpected signing block size");
            var buf = block.getByteBuffer(0, Math.toIntExact(block.size())).order(ByteOrder.LITTLE_ENDIAN);
            require(buf.getLong()==block.size()-8, "Invalid block");
            buf.limit(buf.limit()-24); // trailing length and magic
            while (buf.hasRemaining()) {
                var entry = take(buf, Math.toIntExact(buf.getLong()));
                int id = entry.getInt();
                if (id==V2 || id==V3)
                    require(records.put(id, response(entry, id))==null, "Duplicate signature");
            }
        }
        require(records.size()==2, "Missing signatures");
        Files.write(output, List.of(candidate, hash(signed), records.get(V2), records.get(V3)),
                StandardOpenOption.CREATE_NEW);
    }

    public String getKmsType() { return "iron-joker-offline"; }
    static boolean valid(byte[] data, byte[] sig) throws InvalidKeyException, NoSuchAlgorithmException, SignatureException {
        var v = Signature.getInstance("SHA256withRSA");
        v.initVerify(signer);
        v.update(data);
        return v.verify(sig);
    }
    public SignerEngine getInstance(KeyConfig.Kms config, String algorithm, AlgorithmParameterSpec params) {
        require(config.keyAlias.equals(candidate) && algorithm.equalsIgnoreCase("SHA256withRSA")
                && params==null, "Unexpected signature request");
        return data -> {
            byte[] sig = responses.remove(sha(data));
            if (sig==null || !valid(data, sig)) throw new SignatureException("Signature mismatch");
            return sig;
        };
    }
    static void assemble(Path source, Path receipt, Path output, String expected) throws Exception {
        require(Files.size(receipt)<4096, "Invalid receipt");
        var lines = Files.readAllLines(receipt);
        require(lines.size()==4 && lines.get(0).equals(candidate)
                && lines.get(1).equals(expected) && expected.matches("[a-f0-9]{64}"), "Hash mismatch");
        for (String line : lines.subList(2,4)) {
            var fields = line.split(" ",-1);
            require(fields.length==2 && fields[0].matches("[a-f0-9]{64}")
                    && responses.put(fields[0], Base64.getDecoder().decode(fields[1]))==null,
                    "Invalid or duplicate response");
        }
        var kms = new KeyConfig.Kms(new Detached().getKmsType(), candidate);
        var config = new ApkSigner.SignerConfig.Builder("IronJoker", kms, List.of(signer)).build();
        var tmp = Files.createTempFile(output.toAbsolutePath().getParent(), "apk-", ".tmp");
        try {
            new ApkSigner.Builder(List.of(config)).setInputApk(source.toFile()).setOutputApk(tmp.toFile())
                    .setV1SigningEnabled(false).setV2SigningEnabled(true)
                    .setV3SigningEnabled(true).setV4SigningEnabled(false).build().sign();
            require(responses.isEmpty() && expected.equals(hash(tmp)), "Output differs from offline APK");
            verify(tmp);
            Files.move(tmp,output);
        } finally { Files.deleteIfExists(tmp); }
    }
    public static void main(String... args) throws Exception {
        require(args.length==7, "export|assemble base.apk candidate.apk candidateSHA receipt.txt signed.apk signedSHA");
        Path source=Path.of(args[2]), receipt=Path.of(args[4]), signed=Path.of(args[5]);
        candidate=hash(source);
        require(candidate.equals(args[3]), "Wrong candidate SHA-256");
        signer=verify(Path.of(args[1]));
        if ("export".equals(args[0])) {
            require(hash(signed).equals(args[6]), "Wrong signed SHA-256");
            export(signed,receipt);
        } else {
            require("assemble".equals(args[0]), "Unknown operation");
            assemble(source,receipt,signed,args[6]);
        }
        System.out.println("Verified " + args[0] + " " + args[6]);
    }
}
