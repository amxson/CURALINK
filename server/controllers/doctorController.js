const Doctor = require("../models/doctorModel");
const User = require("../models/userModel");
const Notification = require("../models/notificationModel");
const Appointment = require("../models/appointmentModel");

// GET all doctors with pagination + search + auto filter broken chains
const getalldoctors = async (req, res) => {
  try {
    let { page = 1, limit = 50, specialization } = req.query;
    page = Math.max(parseInt(page) || 1, 1);
    limit = Math.min(Math.max(parseInt(limit) || 50, 1), 1000);

    // Filter: only doctors, must have userId
    const filter = { isDoctor: true, userId: { $ne: null } };

    // Exclude current user
    if (req.user?.userId) {
      filter._id = { $ne: req.user.userId };
    }

    // Optional search by specialization
    if (specialization) {
      filter.specialization = { $regex: String(specialization).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    }

    // Total docs for pagination
    const total = await Doctor.countDocuments(filter);

    // Fetch doctors with populate
    const doctors = await Doctor.find(filter)
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("userId", "firstname lastname pic") // fetch pic too
      .select("specialization experience fees");

    // Filter out any broken populate chains
    const validDoctors = doctors.filter(doc => doc.userId);

    // Map and sanitize
    const sanitizedDoctors = validDoctors.map(doc => ({
      _id: doc._id,
      specialization: doc.specialization,
      experience: doc.experience,
      fees: doc.fees,
      userId: {
        _id: doc.userId?._id || null,
        firstname: doc.userId?.firstname || "Anonymous",
        lastname: doc.userId?.lastname || "",
        pic:
          doc.userId?.pic ||
          "https://icon-library.com/images/anonymous-avatar-icon/anonymous-avatar-icon-25.jpg",
      },
    }));

    return res.json({
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      doctors: sanitizedDoctors,
    });
  } catch (error) {
    console.error("Error fetching doctors:", error);
    return res.status(500).send("Unable to get doctors");
  }
};

// Other controllers remain the same (getnotdoctors, applyfordoctor, etc.)
// Pending doctor applications, shown to admins.
const getnotdoctors = async (req, res) => {
  try {
    const applications = await Doctor.find({ isDoctor: false }).populate("userId", "firstname lastname email pic");
    return res.send(applications.filter((application) => application.userId));
  } catch (error) {
    console.error("Error fetching applications:", error);
    res.status(500).send("Unable to get applications");
  }
};

const applyfordoctor = async (req, res) => {
  try {
    const alreadyFound = await Doctor.findOne({ userId: req.user.userId });
    if (alreadyFound) return res.status(400).send("Application already exists");

    const { specialization, experience, fees } = req.body;
    if (!specialization || !experience || !fees)
      return res.status(400).send("All fields are required");

    const doctor = new Doctor({
      specialization,
      experience,
      fees,
      userId: req.user.userId,
    });
    await doctor.save();
    return res.status(201).send("Application submitted successfully");
  } catch (error) {
    console.error("Error submitting application:", error);
    res.status(500).send("Unable to submit application");
  }
};

const acceptdoctor = async (req, res) => {
  try {
    const { id } = req.body;
    const application = await Doctor.findOneAndUpdate({ userId: id }, { isDoctor: true });
    if (!application) return res.status(404).send("Application not found");
    await User.findOneAndUpdate({ _id: id, role: { $ne: "Admin" } }, { role: "Doctor", status: "accepted" });

    const notification = new Notification({
      userId: id,
      content: "Congratulations, Your application has been accepted.",
    });
    await notification.save();
    return res.status(201).send("Application accepted notification sent");
  } catch (error) {
    console.error("Error accepting doctor application:", error);
    res.status(500).send("Error while sending notification");
  }
};

const rejectdoctor = async (req, res) => {
  try {
    const { id } = req.body;
    const application = await Doctor.findOneAndDelete({ userId: id, isDoctor: false });
    if (!application) return res.status(404).send("Application not found");
    await User.findByIdAndUpdate(id, { status: "rejected" });

    const notification = new Notification({
      userId: id,
      content: "Sorry, Your application has been rejected.",
    });
    await notification.save();
    return res.status(201).send("Application rejection notification sent");
  } catch (error) {
    console.error("Error rejecting doctor application:", error);
    res.status(500).send("Error while rejecting application");
  }
};

const deletedoctor = async (req, res) => {
  try {
    const { userId } = req.body;
    await User.findOneAndUpdate({ _id: userId, role: "Doctor" }, { role: "Patient" });
    await Doctor.findOneAndDelete({ userId });
    await Appointment.updateMany({ doctorId: userId, status: { $in: ["Pending", "Accepted"] } }, { status: "Cancelled" });
    return res.send("Doctor deleted successfully");
  } catch (error) {
    console.error("Error deleting doctor:", error);
    res.status(500).send("Unable to delete doctor");
  }
};

module.exports = {
  getalldoctors,
  getnotdoctors,
  applyfordoctor,
  acceptdoctor,
  rejectdoctor,
  deletedoctor,
};
