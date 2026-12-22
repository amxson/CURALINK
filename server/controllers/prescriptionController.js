const Prescription = require("../models/prescriptionModel");
const { treats } = require("../middleware/auth");

const createPrescription = async (req, res) => {
  try {
    const { userId, appointmentId, medicines } = req.body;
    if (!(await treats(req.user, userId))) return res.status(403).json({ message: "This patient has no appointment with you" });
    if (!Array.isArray(medicines) || !medicines.length) return res.status(400).json({ message: "Add at least one medicine" });

    await new Prescription({ userId, doctorId: req.user.userId, appointmentId, medicines }).save();
    res.status(201).json({ message: "Prescription sent to patient successfully" });
  } catch (error) {
    console.error("Prescription Save Error:", error);
    const invalid = error.name === "ValidationError";
    res.status(invalid ? 400 : 500).json({ message: invalid ? "Check the medicine details" : "Error saving prescription" });
  }
};

const getPatientPrescriptions = async (req, res) => {
  try {
    const { userId } = req.params;
    const prescriptions = await Prescription.find({ userId })
      .populate("doctorId", "firstname lastname")
      .sort({ createdAt: -1 });
    res.status(200).json(prescriptions);
  } catch (error) {
    res.status(500).json({ message: "Error fetching prescriptions" });
  }
};

module.exports = { createPrescription, getPatientPrescriptions };
