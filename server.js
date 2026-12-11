import express from "express";
import cors from "cors";
import mongoose from "mongoose";

const app = express();

app.set("trust proxy", true);
app.use(cors({ origin: "*" }));
app.use(express.json());

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error("Falta la variable de entorno MONGODB_URI.");
} else {
  mongoose
    .connect(MONGODB_URI)
    .then(() => console.log("Conectado exitosamente a MongoDB Atlas"))
    .catch((err) => console.error("Error al conectar a MongoDB Atlas:", err));
}

function obtenerDiaLocal(fecha = new Date()) {
  // Devuelve YYYY-MM-DD en hora de México para evitar desfases con UTC
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(fecha);
}

const AccesoSchema = new mongoose.Schema({
  nombre: { type: String, required: true, trim: true },
  edad: { type: Number, required: true },
  genero: { type: String, required: true, trim: true },
  dispositivo: { type: String, required: true, trim: true },
  ip: { type: String, required: true, trim: true, index: true },
  dia: { type: String, required: true, index: true },
  fechaAcceso: { type: Date, default: Date.now, index: true }
});

const ContadorSchema = new mongoose.Schema({
  _id: { type: String, default: "total_accesos" },
  total: { type: Number, default: 0 }
});

const Acceso = mongoose.model("Acceso", AccesoSchema);
const Contador = mongoose.model("Contador", ContadorSchema);

function obtenerIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "desconocida";
}

app.get("/", (req, res) => {
  res.status(200).json({ ok: true, servicio: "backend-portal-ssc" });
});

app.post("/api/acceso", async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        ok: false,
        mensaje: "Base de datos no conectada. Revisa MONGODB_URI y la conexión a Atlas."
      });
    }

    const { nombre, edad, genero, dispositivo } = req.body;
    const nombreLimpio = typeof nombre === "string" ? nombre.trim() : "";
    const edadNum = Number(edad);
    const generoLimpio = typeof genero === "string" ? genero.trim() : "";

    if (!nombreLimpio || !Number.isFinite(edadNum) || edadNum <= 0 || !generoLimpio) {
      return res.status(400).json({
        ok: false,
        mensaje: "Nombre, edad válida y género son requeridos."
      });
    }

    const ip = obtenerIp(req);
    const ahora = new Date();
    const dia = obtenerDiaLocal(ahora);
    const hace48Horas = new Date(ahora.getTime() - 48 * 60 * 60 * 1000);

    // Verifica si esta IP ya quedó registrada dentro de las últimas 48 horas
    const registroReciente = await Acceso.findOne({
      ip,
      fechaAcceso: { $gte: hace48Horas }
    });

    if (registroReciente) {
      let docContador = await Contador.findById("total_accesos");
      const totalDocumentos = await Acceso.countDocuments();

      if (!docContador) {
        docContador = await Contador.create({
          _id: "total_accesos",
          total: totalDocumentos
        });
      } else if (docContador.total < totalDocumentos) {
        docContador.total = totalDocumentos;
        await docContador.save();
      }

      // Permite el acceso sin crear otro documento ni incrementar el contador
      return res.status(200).json({
        ok: true,
        registradoNuevo: false,
        dia: registroReciente.dia || dia,
        mensaje: "Acceso concedido. Tu IP ya está registrada dentro de las últimas 48 horas.",
        totalAccesos: docContador.total
      });
    }

    await Acceso.create({
      nombre: nombreLimpio,
      edad: edadNum,
      genero: generoLimpio,
      dispositivo:
        typeof dispositivo === "string" && dispositivo.trim()
          ? dispositivo.trim()
          : req.headers["user-agent"] || "Desconocido",
      ip,
      dia,
      fechaAcceso: ahora
    });

    const totalDocumentos = await Acceso.countDocuments();
    let docContadorActualizado = await Contador.findById("total_accesos");

    if (!docContadorActualizado) {
      docContadorActualizado = await Contador.create({
        _id: "total_accesos",
        total: totalDocumentos
      });
    } else {
      docContadorActualizado.total = Math.max(
        docContadorActualizado.total + 1,
        totalDocumentos
      );
      await docContadorActualizado.save();
    }

    return res.status(201).json({
      ok: true,
      registradoNuevo: true,
      dia,
      mensaje: "Registro completado con éxito.",
      totalAccesos: docContadorActualizado.total
    });
  } catch (error) {
    console.error("Error en POST /api/acceso:", error);
    return res.status(500).json({
      ok: false,
      mensaje: "Error interno al procesar registro."
    });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Servidor escuchando en puerto ${PORT}`));
