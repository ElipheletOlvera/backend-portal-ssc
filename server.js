import express from "express";
import cors from "cors";
import mongoose from "mongoose";

const app = express();

// Permitir peticiones desde tu sitio en GitHub Pages
app.use(cors({ origin: "*" }));
app.use(express.json());

// Conexión a MongoDB Atlas mediante variable de entorno
const MONGODB_URI = process.env.MONGODB_URI;

mongoose.connect(MONGODB_URI)
  .then(() => console.log("Conectado exitosamente a MongoDB Atlas"))
  .catch((err) => console.error("Error al conectar a MongoDB Atlas:", err));

// Esquemas de MongoDB
const AccesoSchema = new mongoose.Schema({
  nombre: { type: String, required: true },
  edad: { type: Number, required: true },
  genero: { type: String, required: true },
  dispositivo: { type: String, required: true },
  ip: { type: String, required: true },
  fechaAcceso: { type: Date, default: Date.now }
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
  return req.socket?.remoteAddress || "desconocida";
}

// Ruta para registrar accesos con validación de 48h
app.post("/api/acceso", async (req, res) => {
  try {
    const { nombre, edad, genero, dispositivo } = req.body;

    if (!nombre || !edad || !genero) {
      return res.status(400).json({ ok: false, mensaje: "Nombre, edad y género son requeridos." });
    }

    const ip = obtenerIp(req);
    const hace48Horas = new Date(Date.now() - 48 * 60 * 60 * 1000);

    // Buscar si esta IP accedió en las últimas 48 horas
    const registroReciente = await Acceso.findOne({
      ip,
      fechaAcceso: { $gte: hace48Horas }
    });

    if (registroReciente) {
      const docContador = await Contador.findById("total_accesos");
      return res.json({
        ok: true,
        registradoNuevo: false,
        mensaje: "Acceso concedido. Tu IP ya se encuentra registrada dentro de las últimas 48 horas.",
        totalAccesos: docContador?.total || 0
      });
    }

    // Si pasaron 48 horas o es primera vez, registrar y sumar al contador
    await Acceso.create({
      nombre,
      edad: Number(edad),
      genero,
      dispositivo: dispositivo || req.headers["user-agent"] || "Desconocido",
      ip,
      fechaAcceso: new Date()
    });

    const docContadorActualizado = await Contador.findByIdAndUpdate(
      "total_accesos",
      { $inc: { total: 1 } },
      { new: true, upsert: true }
    );

    return res.status(201).json({
      ok: true,
      registradoNuevo: true,
      mensaje: "Registro completado con éxito.",
      totalAccesos: docContadorActualizado.total
    });
  } catch (error) {
    console.error("Error en servidor:", error);
    return res.status(500).json({ ok: false, mensaje: "Error interno al procesar registro." });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Servidor escuchando en puerto ${PORT}`));