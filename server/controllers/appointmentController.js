const Appointment = require("../models/appointmentModel");
const Notification = require("../models/notificationModel");
const User = require("../models/userModel");
const Doctor = require("../models/doctorModel");

const notify = (userId, content) => new Notification({ userId, content }).save();
const fullName = (user) => user ? `${user.firstname} ${user.lastname}` : "a user";

const book = async (req, res, opd) => {
  const { date, time, doctorId, opdType, roomNumber } = req.body;
  const userId = req.user.userId;
  if (typeof date !== "string" || !date || typeof time !== "string" || !time || !require("mongoose").isValidObjectId(doctorId)) return res.status(400).send("Doctor, date and time are required");
  if (String(doctorId) === String(userId)) return res.status(400).send("You cannot book yourself");
  const profile = await Doctor.findOne({ userId: doctorId, isDoctor: true }).populate("userId");
  if (!profile?.userId) return res.status(404).send("Doctor not found");

  const result = await new Appointment({ date, time, doctorId, userId, ...(opd ? { opdType: opdType || profile.specialization, roomNumber } : {}) }).save();
  const label = opd ? "an OPD appointment" : "an appointment";
  const patient = await User.findById(userId);
  await notify(userId, `You booked ${label} with Dr. ${fullName(profile.userId)} for ${date} ${time}`);
  await notify(doctorId, `You have ${label} with ${fullName(patient)} on ${date} at ${time}`);
  return res.status(201).send(result);
};

// Get all appointments with optional search
const getallappointments = async (req, res) => {
  try {
    const keyword = req.user.role !== "Admin"
      ? { $or: [{ userId: req.user.userId }, { doctorId: req.user.userId }] }
      : req.query.search
      ? { $or: [{ userId: req.query.search }, { doctorId: req.query.search }] }
      : {};

    const appointments = await Appointment.find(keyword)
      .populate("doctorId")
      .populate("userId");
    return res.send(appointments);
  } catch (error) {
    console.error("Error fetching appointments:", error);
    res.status(500).send("Unable to get appointments");
  }
};

// Book a new appointment
const bookappointment = async (req, res) => {
  try {
    await book(req, res, false);
  } catch (error) {
    console.error("Error booking appointment:", error);
    res.status(500).send("Unable to book appointment");
  }
};

// Mark appointment as completed
const completed = async (req, res) => {
  try {
    if (!req.manages) return res.status(403).send("Only the doctor can complete an appointment");
    const appointment = req.appointment;
    appointment.status = "Completed";
    await appointment.save();

    const [patient, doctor] = await Promise.all([User.findById(appointment.userId), User.findById(appointment.doctorId)]);
    await notify(appointment.userId, `Your appointment with Dr. ${fullName(doctor)} has been completed`);
    await notify(appointment.doctorId, `Your appointment with ${fullName(patient)} has been completed`);
    return res.status(201).send("Appointment completed");
  } catch (error) {
    console.error("Error completing appointment:", error);
    res.status(500).send("Unable to complete appointment");
  }
};

// Count all appointments
const countAllAppointments = async (req, res) => {
  try {
    const totalAppointments = await Appointment.countDocuments();
    return res.json({ totalAppointments });
  } catch (error) {
    console.error("Error counting appointments:", error);
    res.status(500).send("Unable to count appointments");
  }
};

// Count completed appointments
const countCompletedAppointments = async (req, res) => {
  try {
    const completedAppointments = await Appointment.countDocuments({ status: "Completed" });
    return res.json({ completedAppointments });
  } catch (error) {
    console.error("Error counting completed appointments:", error);
    res.status(500).send("Unable to count completed appointments");
  }
};

// --- OPD APPOINTMENTS ---

// 1️⃣ Create OPD appointment
const createOPDAppointment = async (req, res) => {
  try {
    await book(req, res, true);
  } catch (error) {
    console.error("Error booking OPD appointment:", error);
    res.status(500).send("Unable to book OPD appointment");
  }
};

// 2️⃣ Get OPD appointments
const getOPDAppointments = async (req, res) => {
  try {
    const doctorId = req.params.doctorId;
    let filter = { opdType: { $exists: true } }; // only OPD appointments

    if (doctorId && req.user.role !== "Admin" && String(doctorId) !== String(req.user.userId)) return res.status(403).send("Access denied");
    if (doctorId) filter.doctorId = doctorId;
    else filter.userId = req.user.userId;

    const appointments = await Appointment.find(filter)
      .populate("doctorId")
      .populate("userId");

    return res.send(appointments);
  } catch (error) {
    console.error("Error fetching OPD appointments:", error);
    res.status(500).send("Unable to get OPD appointments");
  }
};

// 3️⃣ Update OPD status
const updateOPDStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!status) return res.status(400).send("Status is required");
    const appointment = await Appointment.findByIdAndUpdate(
      req.appointment._id,
      { status },
      { new: true }
    ).populate("doctorId userId");

    if (!appointment) return res.status(404).send("Appointment not found");

    // Notify user and doctor
    await notify(req.appointment.userId, `Your OPD appointment with Dr. ${fullName(appointment.doctorId)} is now ${status}`);
    await notify(req.appointment.doctorId, `OPD appointment with ${fullName(appointment.userId)} is now ${status}`);

    return res.send(appointment);
  } catch (error) {
    console.error("Error updating OPD status:", error);
    res.status(500).send("Unable to update OPD appointment status");
  }
};

// Add these to your appointmentController.js

// Update Appointment Status (Accept, Cancel, etc.)
const updateStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!status) return res.status(400).send("Status is required");

    const appointment = await Appointment.findByIdAndUpdate(
      req.appointment._id,
      { status },
      { new: true }
    ).populate("userId doctorId");

    if (!appointment) return res.status(404).send("Appointment not found");


    await notify(req.appointment.userId, `Your appointment with Dr. ${fullName(appointment.doctorId)} is now ${status}`);

    return res.status(200).send(`Appointment ${status}`);
  } catch (error) {
    console.error("Error updating status:", error);
    res.status(500).send("Unable to update appointment");
  }
};


const deleteAppointment = async (req, res) => {
  try {
    await Appointment.findByIdAndDelete(req.appointment._id);
    return res.status(200).send("Appointment discarded successfully");
  } catch (error) {
    res.status(500).send("Unable to discard appointment");
  }
};




module.exports = {
  getallappointments,
  bookappointment,
  countAllAppointments,
  countCompletedAppointments,
  completed,

  // OPD functions

  createOPDAppointment,
  getOPDAppointments,
  updateOPDStatus,

  updateStatus,
  deleteAppointment,
};
