const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

// No es necesario inicializar admin si ya se hizo en index.js
const db = admin.firestore();

function normalizeRut(rut) {
  if (!rut || typeof rut !== 'string') return "";
  return rut.replace(/[\.\-\s]/g, "").toUpperCase();
}

function formatRutDisplay(rutNorm) {
  if (!rutNorm || rutNorm.length < 2) return rutNorm;
  const body = rutNorm.slice(0, -1);
  const dv = rutNorm.slice(-1);
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formattedBody}-${dv}`;
}

exports.loginWithRut = onCall(
  {
    region: 'us-central1',
    cors: true,
  },
  async (request) => {
    const data = request.data;
    const rut = data.rut;
    const password = data.password;
    const apiKey = data.apiKey;

    if (!rut || !password || !apiKey) {
      throw new HttpsError('invalid-argument', 'El RUT, contraseña y apiKey son obligatorios.');
    }

    const rutNorm = normalizeRut(rut);
    if (!rutNorm) {
      throw new HttpsError('invalid-argument', 'Formato de RUT inválido.');
    }

    try {
      // 1. Buscar el UID asociado al RUT en el RutIndex
      const indexRef = db.collection('RutIndex').doc(rutNorm);
      const indexDoc = await indexRef.get();

      let uid = indexDoc.exists ? indexDoc.data().uid : null;
      let userRecord = null;

      // 2. Obtener el usuario en Firebase Auth usando el UID indexado
      if (uid) {
        try {
          userRecord = await admin.auth().getUser(uid);
        } catch (authLookupErr) {
          if (authLookupErr?.code !== 'auth/user-not-found') {
            throw authLookupErr;
          }
          userRecord = null;
        }
      }

      // 2b. Auto-reparación segura: si RutIndex faltaba o apuntaba a un duplicado/eliminado sin cuenta Auth,
      //     buscar el colaborador real por rutNormalized o rut formateado que sí tenga cuenta en Firebase Auth.
      if (!userRecord) {
        const formattedRut = formatRutDisplay(rutNorm);
        const [byNormSnap, byFormattedSnap] = await Promise.all([
          db.collection('Colaboradores').where('rutNormalized', '==', rutNorm).limit(5).get(),
          db.collection('Colaboradores').where('rut', '==', formattedRut).limit(5).get(),
        ]);

        const candidateDocs = new Map();
        for (const d of [...byNormSnap.docs, ...byFormattedSnap.docs]) {
          candidateDocs.set(d.id, d.data());
        }

        const authMatches = [];
        for (const [candId, candData] of candidateDocs.entries()) {
          if (!candData?.email) continue;
          try {
            const rec = await admin.auth().getUser(candId);
            if (rec && rec.email) {
              authMatches.push({ uid: candId, userRecord: rec });
            }
          } catch {
            // Este candidato no tiene cuenta Auth — ignorar
          }
        }

        if (authMatches.length === 1) {
          uid = authMatches[0].uid;
          userRecord = authMatches[0].userRecord;
          await indexRef.set({
            uid,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            ...(indexDoc.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
          }, { merge: true });
          console.log(`[loginWithRut] RutIndex/${rutNorm} auto-reparado -> UID ${uid}`);
        } else {
          throw new HttpsError('not-found', 'Identificador o contraseña incorrectos.');
        }
      }

      const email = userRecord.email;

      if (!email) {
        throw new HttpsError('internal', 'La cuenta no tiene un correo asociado.');
      }

      // 3. Validar la contraseña contra Firebase Auth mediante REST API
      const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email,
          password: password,
          returnSecureToken: true
        })
      });

      const responseData = await response.json();

      if (!response.ok) {
        console.error('Error de autenticación REST:', responseData);
        // Error genérico para no filtrar información
        throw new HttpsError('unauthenticated', 'Identificador o contraseña incorrectos.');
      }

      // Verificación de seguridad adicional
      if (responseData.localId !== uid) {
         throw new HttpsError('internal', 'Mapeo de UID inconsistente.');
      }

      // 4. Crear un Custom Token
      const customToken = await admin.auth().createCustomToken(uid);

      return {
        token: customToken
      };

    } catch (error) {
      if (error instanceof HttpsError) {
        throw error;
      }
      console.error('Error en loginWithRut:', error);
      throw new HttpsError('internal', 'Error al procesar la solicitud de inicio de sesión.');
    }
  }
);
