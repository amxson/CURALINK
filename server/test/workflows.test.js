const {test} = require('node:test');
const assert = require('node:assert/strict');
const {MongoMemoryServer} = require('mongodb-memory-server');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

test('CuraLink patient, staff, appointment, lab and prescription workflows', {timeout:180000}, async () => {
  const db = await MongoMemoryServer.create();
  process.env.MONGO_URI = db.getUri();
  process.env.JWT_SECRET_KEY = 'isolated-test-signing-secret';
  process.env.SESSION_SECRET = 'isolated-session-secret';
  delete process.env.GEMINI_API_KEY;
  const app = require('../server');
  await require('../db/conn')();
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const User = require('../models/userModel');
  const id = () => new mongoose.Types.ObjectId();
  const token = (user) => jwt.sign({userId: String(user._id), role:user.role}, process.env.JWT_SECRET_KEY, {expiresIn:'1h'});
  async function request(path, method='GET', body, auth) {
    const response = await fetch(base + '/api/' + path, {method, headers:{'Content-Type':'application/json', ...(auth ? {Authorization:`Bearer ${auth}`} : {})}, ...(body ? {body:JSON.stringify(body)} : {})});
    const text = await response.text(); let data; try {data=JSON.parse(text);} catch {data=text;}
    return {status:response.status, data};
  }
  try {
    const admin = await User.create({firstname:'Admin',lastname:'Tester',email:'admin@example.test',password:'test-only',role:'Admin'});
    const a = token(admin);
    const patient = {firstname:'Patient',lastname:'Tester',email:'patient@example.test',password:'Testpass123',role:'Patient'};
    assert.equal((await request('user/register','POST',patient)).status,201);
    assert.equal((await request('user/register','POST',{...patient,email:'bad@example.test',role:'Admin'})).status,403);
    const login = await request('user/login','POST',{email:patient.email,password:patient.password});
    assert.equal(login.status,200); const p = login.data.token;
    const patientId = jwt.decode(p).userId;
    assert.equal((await request('user/add-staff','POST',{},p)).status,403);
    for (const role of ['Doctor','Technician']) {
      assert.equal((await request('user/add-staff','POST',{firstname:role,lastname:'Tester',email:role+'@example.test',password:'Testpass123',role,specialization:'Cardiologist'},a)).status,201);
    }
    const doctor = await User.findOne({role:'Doctor'}); const d=token(doctor);
    const tech = await User.findOne({role:'Technician'}); const t=token(tech);
    const directory=await request('doctor/getalldoctors'); assert.equal(directory.data.doctors.length,1);
    const booking=await request('appointment/opd/create','POST',{doctorId:String(doctor._id),doctorname:'Doctor Tester',date:'2027-01-15',time:'10:00',opdType:'Cardiology'},p);
    assert.equal(booking.status,201);
    assert.equal((await request('appointment/status','PUT',{appointid:booking.data._id,status:'Accepted'},d)).status,200);
    const unrelated=jwt.sign({userId:String(id()),role:'Patient'},process.env.JWT_SECRET_KEY);
    assert.equal((await request('appointment/discard','DELETE',{appointid:booking.data._id},unrelated)).status,403);
    const labs=await request('lab/request','POST',{patientId,testName:'Blood test',category:'Blood Work',description:'Fictional test'},d);
    assert.equal(labs.status,201); const labId=labs.data.newTest._id;
    assert.equal((await request('lab/upload-result','PUT',{labId,testResult:'Test complete',resultFile:'data:text/plain;base64,dGVzdA==',resultFileName:'test.txt'},t)).status,200);
    assert.equal((await request('lab/download/'+labId,'GET',null,p)).data.fileName,'test.txt');
    assert.equal((await request('lab/download/'+labId,'GET',null,unrelated)).status,403);
    assert.equal((await request('prescription/create','POST',{userId:patientId,appointmentId:booking.data._id,medicines:[{name:'Fictional medicine',dosage:'test',frequency:'test',duration:'test'}]},d)).status,201);
    assert.equal((await request('prescription/patient/'+patientId,'GET',null,p)).data.length,1);
    assert.equal((await request('lab/patient/'+patientId,'GET',null,unrelated)).status,403);
    assert.equal((await request('user/updateprofile','PUT',{role:'Admin',firstname:'Updated'},p)).status,200);
    assert.equal((await User.findById(patientId)).role,'Patient');
    assert.equal((await request('chat','POST',{prompt:42})).status,400);
    assert.equal((await request('chat','POST',{prompt:'chest pain'})).status,200);
    assert.equal((await request('chat','POST',{prompt:'Find a department'})).status,503);
    assert.equal((await request('health')).data.database,'connected');
  } finally {await new Promise(resolve=>server.close(resolve)); await mongoose.disconnect(); await db.stop();}
});


test('demo data contains linked records and distinct hashed login credentials', async () => {
 const {buildData}=require('../scripts/seed-demo');const data=await buildData();
 assert.equal(data.doctors.length,20);assert.equal(data.users.filter(u=>u.role==='Patient').length,4);
 assert.equal(new Set(data.doctors.map(d=>d.specialization)).size,20);
 assert.equal(new Set(data.accounts.map(a=>a.email)).size,26);assert.equal(new Set(data.accounts.map(a=>a.password)).size,26);
 const ids=new Set(data.users.map(u=>String(u._id)));
 for(const [model,key]of [[require('../models/userModel'),'users'],[require('../models/doctorModel'),'doctors'],[require('../models/appointmentModel'),'appointments'],[require('../models/labModel'),'labs'],[require('../models/prescriptionModel'),'prescriptions']])for(const record of data[key])assert.equal(new model(record).validateSync(),undefined);
 for(const d of data.doctors)assert.ok(ids.has(String(d.userId)));
 for(const a of data.appointments){assert.ok(ids.has(String(a.userId)));assert.ok(ids.has(String(a.doctorId)));}
 assert.equal(data.appointments.filter(a=>a.status==='Completed').length,28);
 assert.ok(await require('bcrypt').compare(data.accounts[0].password,data.users[0].password));
});

test('access rules: no self-made doctors, private records, single-use reset links', {timeout:180000}, async () => {
  const db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri());
  const app = require('../server');
  const User = require('../models/userModel');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (path, method='GET', body, auth) => {
    const r = await fetch(base + path, {method, headers:{'Content-Type':'application/json', ...(auth ? {Authorization:`Bearer ${auth}`} : {})}, ...(body ? {body:JSON.stringify(body)} : {})});
    const t = await r.text(); let data; try {data=JSON.parse(t);} catch {data=t;}
    return {status:r.status, data};
  };
  const sign = (u) => jwt.sign({userId:String(u._id), role:u.role}, process.env.JWT_SECRET_KEY);
  try {
    const make = (email, role) => User.create({firstname:'Sample',lastname:'Person',email,password:'x-hash-value',role});
    const [a, b, fake] = [await make('a@example.test','Patient'), await make('b@example.test','Patient'), await make('fake@example.test','Doctor')];
    assert.equal((await call('user/register','POST',{firstname:'Would',lastname:'Be',email:'d@example.test',password:'Testpass123',role:'Doctor'})).status, 403);
    assert.equal((await call('user/getallusers','GET',null,sign(a))).status, 403);
    assert.equal((await call('user/getuser/'+b._id,'GET',null,sign(a))).status, 403);
    assert.equal((await call('user/getuser/'+a._id,'GET',null,sign(a))).data.password, undefined);
    assert.equal((await call('lab/patient/'+a._id,'GET',null,sign(fake))).status, 403);
    assert.equal((await call('user/resetpassword/'+b._id+'/'+sign(a),'POST',{password:'Changed123'})).status, 400);
    const link = jwt.sign({id:String(a._id)}, process.env.JWT_SECRET_KEY + a.password);
    assert.equal((await call(`user/resetpassword/${a._id}/${link}`,'POST',{password:'Changed123'})).status, 200);
    assert.equal((await call(`user/resetpassword/${a._id}/${link}`,'POST',{password:'Again12345'})).status, 400);
    const Appointment = require('../models/appointmentModel');
    const mine = await Appointment.create({userId:a._id, doctorId:b._id, date:'2027-01-15', time:'10:00'});
    const theirs = await Appointment.create({userId:b._id, doctorId:fake._id, date:'2027-01-15', time:'11:00'});
    assert.equal((await call('appointment/status','PUT',{appointid:String(mine._id),status:'Accepted'},sign(a))).status, 403);
    await call('appointment/opd/status','PATCH',{appointid:String(mine._id),appointmentId:String(theirs._id),status:'Cancelled'},sign(a));
    assert.equal((await Appointment.findById(theirs._id)).status, 'Pending');
  } finally {await new Promise(resolve=>server.close(resolve)); await mongoose.disconnect(); await db.stop();}
});
