const User = require("../models/userModel");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const Doctor = require("../models/doctorModel");
const Appointment = require("../models/appointmentModel");
const nodemailer = require("nodemailer");
require("dotenv").config();

const text = (value) => typeof value === "string" && value.trim().length > 0;
const goodPassword = (value) => typeof value === "string" && value.length >= 5 && value.length <= 72;
const safePicture = (value) => typeof value === "string" && /^(https:\/\/|data:image\/(png|jpe?g|webp|svg\+xml);base64,)/i.test(value);
const resetSecret = (user) => process.env.JWT_SECRET_KEY + user.password;

// Fetch a single user by ID
const getuser = async (req, res) => {
  try {
    if (req.user.role !== "Admin" && String(req.params.id) !== String(req.user.userId)) return res.status(403).send("Access denied");
    const user = await User.findById(req.params.id).select("-password");
    if (!user) {
      return res.status(404).send("User not found");
    }
    return res.send(user);
  } catch (error) {
    console.error("Error fetching user:", error); // Debugging line
    res.status(500).send("Unable to get user");
  }
};

// Fetch all users except the currently logged-in user
const getallusers = async (req, res) => {
  try {
    if (!req.user || !req.user.userId) {
      console.error("User not authenticated"); // Debugging line
      return res.status(401).send("User not authenticated");
    }

    const users = await User.find({ _id: { $ne: req.user.userId } }).select("-password");
    return res.send(users);
  } catch (error) {
    console.error("Error fetching all users:", error);
    res.status(500).send("Unable to get all users");
  }
};


// User login
const login = async (req, res) => {
  try {
    const { email, password, role } = req.body;
    if (!text(email) || !text(password)) return res.status(400).send("Email and password are required");

    const user = await User.findOne({ email: email.trim() });
    if (!user || !(await bcrypt.compare(password, user.password))) return res.status(400).send("Incorrect email or password");

    // Generate JWT token after successful login
    const token = jwt.sign(
      { userId: user._id, isAdmin: user.isAdmin, role: user.role },
      process.env.JWT_SECRET_KEY,
      { expiresIn: "2d" } // Changed to 2 days
    );

    return res.status(200).send({ msg: "User logged in successfully", token });
  } catch (error) {
    console.error("Error logging in user:", error); // Debugging line
    res.status(500).send("Unable to login user");
  }
};


const register = async (req, res) => {
  try {
    const { email, password, firstname, lastname, role, pic } = req.body;
    if (![email, firstname, lastname].every(text) || !password) return res.status(400).send("All fields are required");
    // Doctors apply from a patient account and are approved by an admin.
    if (role !== "Patient") return res.status(403).send("Register as a patient, then apply to become a doctor");
    if (!goodPassword(password)) return res.status(400).send("Password must be 5 to 72 characters");
    if (pic && !safePicture(pic)) return res.status(400).send("Invalid profile picture");

    // Check for existing email
    const emailPresent = await User.findOne({ email });
    if (emailPresent) {
      return res.status(409).send("Email already exists"); // Use 409 Conflict
    }

    // Hash password
    const hashedPass = await bcrypt.hash(password, 10);

    // Create new user
    const newUser = new User({
      firstname,
      lastname,
      email,
      password: hashedPass,
      role,
      pic: pic || undefined
    });

    // Save user to database
    const result = await newUser.save();
    if (!result) {
      console.error("Unable to register user"); // Debugging line
      return res.status(500).send("Unable to register user");
    }

    return res.status(201).send("User registered successfully");
  } catch (error) {
    console.error("Error registering user:", error); // Debugging line
    if (error.name === "ValidationError") return res.status(400).send("Names need at least 3 characters");
    res.status(500).send("Unable to register user");
  }
};

// Update user profile
const updateprofile = async (req, res) => {
  try {
    const { password, ...updateFields } = req.body;
    const allowed = ["firstname", "lastname", "age", "gender", "mobile", "address", "pic"];
    let updateData = Object.fromEntries(Object.entries(updateFields).filter(([key]) => allowed.includes(key)));


    if (updateData.pic === "") delete updateData.pic;
    if (updateData.pic && !safePicture(updateData.pic)) return res.status(400).send("Invalid profile picture");

    if (password) {
      if (!goodPassword(password)) return res.status(400).send("Password must be 5 to 72 characters");
      const hashedPass = await bcrypt.hash(password, 10);
      updateData.password = hashedPass;
    }

    if (!req.user || !req.user.userId) {
      console.error("User not authenticated"); // Debugging line
      return res.status(401).send("User not authenticated");
    }

    console.log("Updating user profile with ID:", req.user.userId); // Debugging line
    const result = await User.findByIdAndUpdate(req.user.userId, updateData, { new: true });
    if (!result) {
      console.error("Unable to update user"); // Debugging line
      return res.status(500).send("Unable to update user");
    }
    return res.status(200).send("User updated successfully");
  } catch (error) {
    console.error("Error updating user profile:", error); // Debugging line
    res.status(500).send("Unable to update user");
  }
};

// Change user password
const changepassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmNewPassword } = req.body;
    const userId = req.user.userId;

    if (newPassword !== confirmNewPassword) {
      console.error("Passwords do not match"); // Debugging line
      return res.status(400).send("Passwords do not match");
    }

    if (!text(currentPassword) || !goodPassword(newPassword)) return res.status(400).send("Password must be 5 to 72 characters");

    console.log("Changing password for user ID:", userId); // Debugging line
    const user = await User.findById(userId);
    if (!user) {
      console.error("User not found"); // Debugging line
      return res.status(404).send("User not found");
    }

    const isPasswordMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isPasswordMatch) {
      console.error("Incorrect current password"); // Debugging line
      return res.status(400).send("Incorrect current password");
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedNewPassword;
    await user.save();

    return res.status(200).send("Password changed successfully");
  } catch (error) {
    console.error("Error changing password:", error); // Debugging line
    return res.status(500).send("Internal Server Error");
  }
};

// Delete user and associated data
const deleteuser = async (req, res) => {
  try {
    const { userId } = req.body;
    console.log("Deleting user with ID:", userId); // Debugging line

    const user = await User.findByIdAndDelete(userId);
    if (!user) {
      console.error("User not found"); // Debugging line
      return res.status(404).send("User not found");
    }

    await Doctor.findOneAndDelete({ userId });
    await Appointment.deleteMany({ $or: [{ userId }, { doctorId: userId }] });

    return res.send("User deleted successfully");
  } catch (error) {
    console.error("Error deleting user:", error); // Debugging line
    res.status(500).send("Unable to delete user");
  }
};

// Handle forgot password request
const forgotpassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!text(email)) return res.status(400).send("Email is required");
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) return res.status(503).send("Password reset email is not configured");

    // Same answer either way, so this cannot be used to discover accounts.
    const done = () => res.status(200).send("If that account exists, a reset link has been sent");
    const user = await User.findOne({ email: email.trim() });
    if (!user) return done();

    // Signing with the current hash makes the link stop working once it is used.
    const token = jwt.sign({ id: user._id }, resetSecret(user), { expiresIn: "1h" });
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    });
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: user.email,
      subject: "Reset Password Link",
      text: `${process.env.CLIENT_URL}/resetpassword/${user._id}/${token}`,
    });
    return done();
  } catch (error) {
    console.error("Error processing password reset:", error.message);
    return res.status(500).send("Unable to send the reset email");
  }
};

// Handle password reset
const resetpassword = async (req, res) => {
  try {
    const { id, token } = req.params;
    const { password } = req.body;
    if (!goodPassword(password)) return res.status(400).send("Password must be 5 to 72 characters");

    const invalid = () => res.status(400).send("Invalid or expired token");
    const user = require("mongoose").isValidObjectId(id) && await User.findById(id);
    if (!user) return invalid();
    try {
      if (jwt.verify(token, resetSecret(user)).id !== String(user._id)) return invalid();
    } catch { return invalid(); }

    user.password = await bcrypt.hash(password, 10);
    await user.save({ validateModifiedOnly: true });
    return res.status(200).send("Password reset successfully");
  } catch (error) {
    console.error("Error resetting password:", error.message);
    return res.status(500).send("Internal Server Error");
  }
};

// Add this to the bottom of userController.js
const addStaff = async (req, res) => {
  try {
    const { firstname, lastname, email, password, role, specialization, experience, fees } = req.body;

    if (!["Doctor", "Technician"].includes(role)) return res.status(400).send("Invalid staff role");
    if (![firstname, lastname, email].every(text) || !goodPassword(password)) return res.status(400).send("Name, email and a password of at least 5 characters are required");

    // 1. Check if email already exists
    const emailPresent = await User.findOne({ email });
    if (emailPresent) {
      return res.status(409).send("Email already exists");
    }

    // 2. Hash password
    const hashedPass = await bcrypt.hash(password, 10);

    // 3. Create the User
    const newUser = new User({
      firstname,
      lastname,
      email,
      password: hashedPass,
      role, // This will be "Doctor" or "Technician"
      isDoctor: role === "Doctor"
    });

    const savedUser = await newUser.save();

    // 4. If the role is Doctor, create the Doctor Profile automatically
    if (role === "Doctor") {
      const newDoctorProfile = new Doctor({
        userId: savedUser._id,
        specialization: specialization || "General Practitioner",
        experience: experience || 1,
        fees: fees || 500,
        isDoctor: true
      });
      await newDoctorProfile.save();
    }

    return res.status(201).send(`${role} added successfully`);
  } catch (error) {
    console.error("Error adding staff:", error);
    res.status(500).send("Unable to add staff member");
  }
};

// Update your module.exports at the very bottom to include addStaff
module.exports = {
  getuser,
  getallusers,
  login,
  register,
  updateprofile,
  deleteuser,
  changepassword,
  forgotpassword,
  resetpassword,
  addStaff, // Add this line
};
