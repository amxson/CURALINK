const express = require("express");
const { auth, isAdmin } = require("../middleware/auth");
const userController = require("../controllers/userController");
const rateLimit = require("../utils/rateLimit");
const userRouter = express.Router();
const signInLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30 });
const resetLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });

userRouter.get("/getuser/:id", auth, (req, res) => userController.getuser(req, res));
userRouter.get("/getallusers", auth, isAdmin, (req, res) => userController.getallusers(req, res));
userRouter.post("/login", signInLimit, (req, res) => userController.login(req, res));
userRouter.post("/register", signInLimit, (req, res) => userController.register(req, res));
userRouter.post("/forgotpassword", resetLimit, (req, res) => userController.forgotpassword(req, res));
userRouter.post("/resetpassword/:id/:token", resetLimit, (req, res) => userController.resetpassword(req, res));
userRouter.put("/updateprofile", auth, (req, res) => userController.updateprofile(req, res));
userRouter.put("/changepassword", auth, (req, res) => userController.changepassword(req, res));
userRouter.post("/add-staff", auth, isAdmin, (req, res) => userController.addStaff(req, res));
userRouter.delete("/deleteuser", auth, isAdmin, (req, res) => userController.deleteuser(req, res));

module.exports = userRouter;
