const express = require("express");
const router = express.Router();
const { createPrescription, getPatientPrescriptions } = require("../controllers/prescriptionController");
const { auth, isDoctor, patientRecord } = require("../middleware/auth");

router.post("/create", auth, isDoctor, createPrescription);
router.get("/patient/:userId", auth, patientRecord("userId"), getPatientPrescriptions);

module.exports = router;
