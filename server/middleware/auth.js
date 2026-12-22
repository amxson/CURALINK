const jwt = require("jsonwebtoken");

const auth = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // 1. Check if the header even exists
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).send("No token provided or invalid format");
    }

    // 2. Safe extraction
    const token = authHeader.split(" ")[1];

    if (!token) {
      return res.status(401).send("Token missing");
    }

    const verifyToken = jwt.verify(token, process.env.JWT_SECRET_KEY);

    if (!verifyToken.userId || !verifyToken.role) {
      return res.status(401).send("Token error");
    }

    req.user = verifyToken;
    next();
  } catch (error) {
    console.log("Auth Middleware Error:", error.message);
    return res.status(401).send("Authentication error");
  }
};

// NEW: Role-based check
const isAdmin = (req, res, next) => {
  if (req.user.role === "Admin") next();
  else res.status(403).send("Access denied. Admins only.");
};

const isTechnician = (req, res, next) => {
  if (req.user.role === "Technician" || req.user.role === "Admin") next();
  else res.status(403).send("Access denied. Laboratory staff only.");
};


const isApprovedDoctor = (userId) => require("../models/doctorModel").exists({ userId, isDoctor: true });

const isDoctor = async (req, res, next) => {
  try {
    if (req.user.role === "Admin") return next();
    if (req.user.role === "Doctor" && await isApprovedDoctor(req.user.userId)) return next();
    res.status(403).send("Doctors only");
  } catch { res.status(500).send("Unable to check access"); }
};

// A doctor may only work with patients who have an appointment with them.
const treats = async (user, patientId) => {
  if (user.role === "Admin") return true;
  if (user.role !== "Doctor" || !require("mongoose").isValidObjectId(patientId)) return false;
  return Boolean(await isApprovedDoctor(user.userId) && await require("../models/appointmentModel").exists({ doctorId: user.userId, userId: patientId }));
};

const selfOrAdmin = (param) => (req, res, next) => req.user.role === "Admin" || String(req.params[param]) === String(req.user.userId) ? next() : res.status(403).send("Access denied");

const patientRecord = (param) => async (req, res, next) => {
  try {
    if (String(req.params[param]) === String(req.user.userId) || await treats(req.user, req.params[param])) return next();
    res.status(403).send("Access denied");
  } catch { res.status(500).send("Unable to check access"); }
};

const appointmentAccess = async (req, res, next) => {
  try {
    const id = req.body.appointid || req.body.appointmentId;
    if (!require("mongoose").isValidObjectId(id)) return res.status(400).send("Valid appointment ID required");
    const appointment = await require("../models/appointmentModel").findById(id);
    if (!appointment) return res.status(404).send("Appointment not found");
    const userId = String(req.user.userId);
    const manages = req.user.role === "Admin" || String(appointment.doctorId) === userId;
    if (!manages && String(appointment.userId) !== userId) return res.status(403).send("Access denied");
    const { status } = req.body;
    if (status && !["Pending", "Accepted", "Cancelled", "Completed"].includes(status)) return res.status(400).send("Invalid appointment status");
    if (status && status !== "Cancelled" && !manages) return res.status(403).send("Only the doctor can change this status");
    // Controllers use this record so they cannot act on a different ID than the one checked.
    req.appointment = appointment;
    req.manages = manages;
    next();
  } catch { res.status(500).send("Unable to check appointment"); }
};
module.exports = { auth, isAdmin, isTechnician, isDoctor, treats, selfOrAdmin, patientRecord, appointmentAccess };
