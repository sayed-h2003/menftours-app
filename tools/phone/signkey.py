"""مفتاح توقيع التطبيق الثابت من سر واحد (PHONE_SIGN = نص عشوائي 32 حرف أو أكتر في GitHub Secrets) ⇒ نفس المفتاح ونفس الشهادة كل مرة.
python3 signkey.py out.p12  (السر في البيئة، وكلمة سر الملف في PHONE_KS_PASS). بيطبع بصمة الشهادة (عامة) بس."""
import os, sys, hashlib, datetime
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import pkcs12
s = os.environ["PHONE_SIGN"].strip()
if len(s) < 32: sys.exit("PHONE_SIGN قصير (32 حرف على الأقل)")
N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
d = int.from_bytes(hashlib.scrypt(s.encode(), salt=b"smartmanager-android-v1", n=2**15, r=8, p=1, maxmem=2**26, dklen=48), "big") % (N - 1) + 1
k = ec.derive_private_key(d, ec.SECP256R1())
nm = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Smart Manager")])
c = (x509.CertificateBuilder().subject_name(nm).issuer_name(nm).public_key(k.public_key()).serial_number(1)
     .not_valid_before(datetime.datetime(2026, 1, 1)).not_valid_after(datetime.datetime(2060, 1, 1)).sign(k, hashes.SHA256(), ecdsa_deterministic=True))
open(sys.argv[1], "wb").write(pkcs12.serialize_key_and_certificates(b"phone", k, c, None, serialization.BestAvailableEncryption(os.environ["PHONE_KS_PASS"].encode())))
print("cert sha256", c.fingerprint(hashes.SHA256()).hex())
