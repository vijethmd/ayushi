const express = require("express");
const mysql = require("mysql2");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const path = require("path");
const bodyParser = require("body-parser");
const flash = require("connect-flash");
const geminiService = require('./gemini-service');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;

app.use(bodyParser.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, "public")));
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(flash());

app.use(session({
  key: 'ayushi_session',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: true,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Simple middleware - remove any existing middleware and use this
app.use((req, res, next) => {
  // Flash messages
  res.locals.success_msg = req.flash("success_msg");
  res.locals.error_msg = req.flash("error_msg");
  
  // User data
  res.locals.user = req.session.user || null;
  
  // Admin status - handle both boolean and integer
  if (req.session.user && req.session.user.is_admin !== undefined) {
    res.locals.isAdmin = !!req.session.user.is_admin; // Convert to boolean
  } else {
    res.locals.isAdmin = false;
  }
  
  console.log('Middleware - User:', req.session.user ? req.session.user.name : 'No user', 'Admin:', res.locals.isAdmin);
  next();
});

const db = mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME
});

db.connect((err) => {
  if (err) throw err;
  console.log("✅ MySQL Connected!");
});

// Helper function to generate AI insights
function generateAIInsights(patientsData, medicinesData) {
  if (!patientsData.length) {
    return "No data available for analysis.";
  }

  const successfulTreatments = patientsData.filter(p => p.treatment_status === 'ongoing');
  const leftTreatments = patientsData.filter(p => p.treatment_status === 'left_ayurveda');
  
  let summary = `Analysis for ${patientsData[0].disease_name}:\n\n`;
  summary += `• Total Patients: ${patientsData.length}\n`;
  summary += `• Ongoing Treatments: ${successfulTreatments.length}\n`;
  summary += `• Patients Left Ayurveda: ${leftTreatments.length}\n\n`;
  
  // Medicine effectiveness analysis
  const medicineStats = {};
  medicinesData.forEach(med => {
    if (!medicineStats[med.name]) {
      medicineStats[med.name] = { count: 0, positive: 0, negative: 0 };
    }
    medicineStats[med.name].count++;
    
    const response = med.response?.toLowerCase() || '';
    if (response.includes('improved') || response.includes('better') || response.includes('positive')) {
      medicineStats[med.name].positive++;
    } else if (response.includes('worse') || response.includes('side effect') || response.includes('negative')) {
      medicineStats[med.name].negative++;
    }
  });
  
  summary += "Medicine Effectiveness:\n";
  Object.entries(medicineStats).forEach(([med, stats]) => {
    const successRate = stats.count > 0 ? ((stats.positive / stats.count) * 100).toFixed(1) : 0;
    summary += `• ${med}: ${successRate}% success rate (${stats.count} patients)\n`;
  });
  
  return summary;
}

// Auth middleware
function checkAuth(req, res, next) {
  if (!req.session.user) return res.redirect("/login");
  next();
}

// Routes

const nodemailer = require('nodemailer');
const crypto = require('crypto');

// Nodemailer configuration
const transporter = nodemailer.createTransport({
  service: 'gmail', // You can use other services like Outlook, Yahoo, etc.
  auth: {
    user: process.env.EMAIL_USER, // Your email
    pass: process.env.EMAIL_PASS  // Your email password or app password
  }
});

// Generate 6-digit OTP
function generateOTP() {
  return crypto.randomInt(100000, 999999).toString();
}

// Send invitation email
async function sendInvitationEmail(email, otp, adminName) {
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: email,
    subject: 'Invitation to Join Ayushi - Ayurvedic Patient Management System',
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #059669, #10b981); color: white; padding: 20px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f8fafc; padding: 30px; border-radius: 0 0 10px 10px; }
          .otp-box { background: white; padding: 20px; text-align: center; border: 2px dashed #059669; border-radius: 8px; margin: 20px 0; }
          .otp-code { font-size: 32px; font-weight: bold; color: #059669; letter-spacing: 5px; }
          .footer { text-align: center; margin-top: 20px; color: #64748b; font-size: 14px; }
          .btn { display: inline-block; background: #059669; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 10px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>🌿 Ayushi Ayurveda</h1>
            <p>Patient Management System</p>
          </div>
          <div class="content">
            <h2>You're Invited to Join Ayushi!</h2>
            <p>Dear Doctor,</p>
            <p>You have been invited by <strong>${adminName}</strong> to join the Ayushi Ayurvedic Patient Management System.</p>
            <p>This platform helps Ayurvedic doctors track patient outcomes, analyze treatment effectiveness, and contribute to Ayurvedic research.</p>
            
            <div class="otp-box">
              <p style="margin: 0 0 15px 0;">Use this OTP to complete your registration:</p>
              <div class="otp-code">${otp}</div>
              <p style="margin: 15px 0 0 0; color: #64748b; font-size: 14px;">This OTP will expire in 24 hours</p>
            </div>

            <div style="text-align: center;">
              <a href="${process.env.APP_URL || 'http://localhost:3000'}/signup" class="btn">Complete Registration</a>
            </div>

            <p><strong>Steps to complete registration:</strong></p>
            <ol>
              <li>Visit the registration page using the button above</li>
              <li>Enter your email address and the OTP provided</li>
              <li>Set your password and complete your profile</li>
              <li>Start managing your Ayurvedic practice!</li>
            </ol>

            <p>If you have any questions, please contact the system administrator.</p>
          </div>
          <div class="footer">
            <p>This is an automated message. Please do not reply to this email.</p>
            <p>&copy; 2024 Ayushi Ayurvedic Patient Management System. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `
  };

  try {
    await transporter.sendMail(mailOptions);
    return true;
  } catch (error) {
    console.error('Error sending email:', error);
    return false;
  }
}

app.get("/", (req, res) => {
  res.render("landing");
});

app.get("/login", (req, res) => res.render("login"));

// Signup with OTP verification
app.get("/signup", (req, res) => {
  res.render("signup", { 
    step: 'email', // email → otp → password
    user: req.session.user || null 
  });
});

// Verify OTP and proceed to password setup
app.post("/signup/verify-otp", async (req, res) => {
  const { email, otp } = req.body;

  if (!email || !otp) {
    req.flash("error_msg", "Email and OTP are required");
    return res.redirect("/signup");
  }

  // Check if invitation exists and is valid
  db.query(
    "SELECT * FROM doctor_invitations WHERE email = ? AND otp = ? AND is_used = false AND expires_at > NOW()",
    [email, otp],
    (err, results) => {
      if (err) {
        console.error('Error verifying OTP:', err);
        req.flash("error_msg", "Error verifying OTP");
        return res.redirect("/signup");
      }

      if (results.length === 0) {
        req.flash("error_msg", "Invalid OTP or invitation has expired");
        return res.redirect("/signup");
      }

      // Store verified email in session for password setup
      req.session.pendingRegistration = {
        email: email,
        invitationId: results[0].id
      };

      res.render("signup", {
        step: 'password',
        email: email,
        user: null
      });
    }
  );
});

// Complete registration with password
app.post("/signup/complete", async (req, res) => {
  const { name, password, confirm_password } = req.body;

  if (!req.session.pendingRegistration) {
    req.flash("error_msg", "Registration session expired. Please start over.");
    return res.redirect("/signup");
  }

  if (!name || !password || !confirm_password) {
    req.flash("error_msg", "All fields are required");
    return res.render("signup", {
      step: 'password',
      email: req.session.pendingRegistration.email,
      user: null
    });
  }

  if (password !== confirm_password) {
    req.flash("error_msg", "Passwords do not match");
    return res.render("signup", {
      step: 'password',
      email: req.session.pendingRegistration.email,
      user: null
    });
  }

  if (password.length < 6) {
    req.flash("error_msg", "Password must be at least 6 characters long");
    return res.render("signup", {
      step: 'password',
      email: req.session.pendingRegistration.email,
      user: null
    });
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const email = req.session.pendingRegistration.email;

  // Create doctor account
  db.query(
    "INSERT INTO doctors (name, email, password, is_admin) VALUES (?, ?, ?, FALSE)",
    [name, email, hashedPassword],
    (err, result) => {
      if (err) {
        console.error('Error creating doctor account:', err);
        
        if (err.code === 'ER_DUP_ENTRY') {
          req.flash("error_msg", "A doctor with this email already exists");
        } else {
          req.flash("error_msg", "Error creating account");
        }
        
        return res.render("signup", {
          step: 'password',
          email: email,
          user: null
        });
      }

      // Mark invitation as used
      db.query(
        "UPDATE doctor_invitations SET is_used = TRUE WHERE id = ?",
        [req.session.pendingRegistration.invitationId],
        (updateErr) => {
          if (updateErr) {
            console.error('Error updating invitation:', updateErr);
          }

          // Clear pending registration session
          delete req.session.pendingRegistration;

          req.flash("success_msg", "Account created successfully! You can now login.");
          res.redirect("/login");
        }
      );
    }
  );
});

app.post("/login", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    req.flash("error_msg", "Both email and password are required.");
    return res.redirect("/login");
  }

  db.query("SELECT * FROM doctors WHERE email = ?", [email], async (err, results) => {
    if (err) throw err;

    if (results.length === 0) {
      req.flash("error_msg", "User not found. Please signup.");
      return res.redirect("/signup");
    }

    const user = results[0];
    const match = await bcrypt.compare(password, user.password);

    if (!match) {
      req.flash("error_msg", "Invalid password.");
      return res.redirect("/login");
    }

    // Explicitly set all fields in session
    req.session.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      is_admin: user.is_admin === 1 || user.is_admin === true // Force boolean
    };

    console.log('LOGIN - User logged in:', {
      name: user.name,
      email: user.email, 
      db_is_admin: user.is_admin,
      session_is_admin: req.session.user.is_admin
    });

    req.flash("success_msg", `Welcome, Dr. ${user.name}!`);
    res.redirect("/dashboard");
  });
});

// Dashboard - Disease Categories
// Dashboard - Disease Categories
// Dashboard - Disease Categories
// Dashboard - Disease Categories (Filtered by doctor's patients)
// Dashboard - Disease Categories (Show all patients to all doctors)
app.get("/dashboard", checkAuth, (req, res) => {
  // First, refresh the user data from database to ensure we have latest is_admin status
  db.query("SELECT is_admin FROM doctors WHERE id = ?", [req.session.user.id], (err, results) => {
    if (err) throw err;
    
    if (results.length > 0) {
      // Update session with latest admin status
      req.session.user.is_admin = results[0].is_admin === 1 || results[0].is_admin === true;
      res.locals.isAdmin = req.session.user.is_admin;
    }
    
    // Get categories with counts (all patients, not filtered by doctor)
    const query = `
      SELECT dc.*, COUNT(DISTINCT d.id) as disease_count,
             COUNT(DISTINCT p.id) as total_patient_count
      FROM disease_categories dc 
      LEFT JOIN diseases d ON dc.id = d.category_id 
      LEFT JOIN patients p ON d.id = p.disease_id
      GROUP BY dc.id
      ORDER BY dc.name ASC
    `;
    
    db.query(query, (err, categories) => {
      if (err) throw err;
      res.render("dashboard", { 
        categories, 
        user: req.session.user
      });
    });
  });
});

// Diseases in a Category (Show all patients to all doctors)
app.get("/category/:id", checkAuth, (req, res) => {
  const categoryId = req.params.id;
  
  const categoryQuery = "SELECT * FROM disease_categories WHERE id = ?";
  const diseasesQuery = `
    SELECT d.*, COUNT(p.id) as patient_count 
    FROM diseases d 
    LEFT JOIN patients p ON d.id = p.disease_id
    WHERE d.category_id = ? 
    GROUP BY d.id
    ORDER BY d.name ASC
  `;
  
  db.query(categoryQuery, [categoryId], (err, categoryResults) => {
    if (err) throw err;
    
    db.query(diseasesQuery, [categoryId], (err, diseases) => {
      if (err) throw err;
      
      res.render("category", { 
        category: categoryResults[0], 
        diseases,
        user: req.session.user 
      });
    });
  });
});

// Patients for a Disease (Show all patients to all doctors)
// Patients for a Disease (Show all patients to all doctors)
app.get("/disease/:id", checkAuth, async (req, res) => {
  const diseaseId = req.params.id;
  
  const diseaseQuery = "SELECT * FROM diseases WHERE id = ?";
  const patientsQuery = `
    SELECT p.*, d.name as doctor_name, p.doctor_id 
    FROM patients p 
    JOIN doctors d ON p.doctor_id = d.id 
    WHERE p.disease_id = ?
    ORDER BY p.created_at DESC
  `;
  const medicinesQuery = `
    SELECT m.*, p.name as patient_name, dr.name as doctor_name, p.doctor_id
    FROM medicines m 
    JOIN patients p ON m.patient_id = p.id 
    JOIN doctors dr ON p.doctor_id = dr.id
    WHERE p.disease_id = ?
    ORDER BY m.start_date DESC
  `;
  
  try {
    const [diseaseResults, patients, medicines] = await Promise.all([
      new Promise((resolve, reject) => {
        db.query(diseaseQuery, [diseaseId], (err, results) => {
          if (err) reject(err);
          else resolve(results);
        });
      }),
      new Promise((resolve, reject) => {
        db.query(patientsQuery, [diseaseId], (err, results) => {
          if (err) reject(err);
          else resolve(results);
        });
      }),
      new Promise((resolve, reject) => {
        db.query(medicinesQuery, [diseaseId], (err, results) => {
          if (err) reject(err);
          else resolve(results);
        });
      })
    ]);

    if (diseaseResults.length === 0) {
      req.flash("error_msg", "Disease not found");
      return res.redirect("/dashboard");
    }

    // Generate AI insights using Gemini
    const aiSummary = await geminiService.generateDiseaseInsights(
      diseaseResults[0].name,
      patients,
      medicines
    );
    
    res.render("disease", {
      disease: diseaseResults[0],
      patients,
      medicines,
      aiSummary,
      user: req.session.user
    });
  } catch (err) {
    console.error('Error loading disease page:', err);
    
    // Fallback: load page without AI insights
    const diseaseResults = await new Promise((resolve) => {
      db.query(diseaseQuery, [diseaseId], (err, results) => {
        if (err) resolve([]);
        else resolve(results);
      });
    });
    
    if (diseaseResults.length === 0) {
      req.flash("error_msg", "Disease not found");
      return res.redirect("/dashboard");
    }
    
    const patients = await new Promise((resolve) => {
      db.query(patientsQuery, [diseaseId], (err, results) => {
        if (err) resolve([]);
        else resolve(results);
      });
    });
    
    const medicines = await new Promise((resolve) => {
      db.query(medicinesQuery, [diseaseId], (err, results) => {
        if (err) resolve([]);
        else resolve(results);
      });
    });
    
    const aiSummary = "AI analysis is temporarily unavailable. Please check back later.";
    
    res.render("disease", {
      disease: diseaseResults[0],
      patients,
      medicines,
      aiSummary,
      user: req.session.user
    });
  }
});

// Add Patient Form
app.get("/patient/add/:diseaseId", checkAuth, (req, res) => {
  const diseaseId = req.params.diseaseId;
  res.render("add-patient", { diseaseId, user: req.session.user });
});

// Add Patient POST (Still assign to current doctor)
app.post("/patient/add", checkAuth, (req, res) => {
  const { name, age, history, disease_id, treatment_status } = req.body;
  
  db.query(
    "INSERT INTO patients (name, age, history, doctor_id, disease_id, treatment_status) VALUES (?, ?, ?, ?, ?, ?)",
    [name, age, history, req.session.user.id, disease_id, treatment_status],
    (err, result) => {
      if (err) throw err;
      
      // Clear Gemini cache for this disease
      geminiService.clearCacheForDisease(disease_id);
      
      req.flash("success_msg", "Patient added successfully!");
      res.redirect(`/disease/${disease_id}`);
    }
  );
});

// Add Medicine Form
app.get("/medicine/add/:patientId", checkAuth, (req, res) => {
  const patientId = req.params.patientId;
  res.render("add-medicine", { patientId, user: req.session.user });
});

// Add Medicine POST - FIXED to handle empty end dates
app.post("/medicine/add", checkAuth, (req, res) => {
  const { patient_id, name, dosage, start_date, end_date, response } = req.body;
  
  // ... your existing validation code ...

  db.query(
    "INSERT INTO medicines (patient_id, name, dosage, start_date, end_date, response) VALUES (?, ?, ?, ?, ?, ?)",
    [patient_id, name, dosage, start_date, endDateValue, response],
    (err, result) => {
      if (err) {
        console.error('Error adding medicine:', err);
        req.flash("error_msg", "Error adding medicine: " + err.message);
        return res.redirect(`/medicine/add/${patient_id}`);
      }
      
      // Get disease_id for redirect and cache clearing
      db.query("SELECT disease_id FROM patients WHERE id = ?", [patient_id], (err, patient) => {
        if (err) {
          console.error('Error fetching patient disease:', err);
          req.flash("error_msg", "Medicine added but error redirecting");
          return res.redirect("/dashboard");
        }
        
        if (patient.length === 0) {
          req.flash("error_msg", "Medicine added but patient not found");
          return res.redirect("/dashboard");
        }
        
        // Clear Gemini cache for this disease
        geminiService.clearCacheForDisease(patient[0].disease_id);
        
        req.flash("success_msg", "Medicine added successfully!");
        res.redirect(`/disease/${patient[0].disease_id}`);
      });
    }
  );
});

// Patient Details
// Patient Details (Only if patient belongs to current doctor)
// Patient Details (Visible to all doctors)
app.get("/patient/:id", checkAuth, (req, res) => {
  const patientId = req.params.id;
  
  const patientQuery = `
    SELECT p.*, d.name as disease_name, dc.name as category_name,
           dr.name as treating_doctor
    FROM patients p 
    JOIN diseases d ON p.disease_id = d.id 
    JOIN disease_categories dc ON d.category_id = dc.id 
    JOIN doctors dr ON p.doctor_id = dr.id
    WHERE p.id = ?
  `;
  
  const medicinesQuery = `
    SELECT m.*, dr.name as prescribed_by
    FROM medicines m 
    LEFT JOIN doctors dr ON (SELECT doctor_id FROM patients WHERE id = m.patient_id) = dr.id
    WHERE m.patient_id = ? 
    ORDER BY m.start_date DESC
  `;
  
  db.query(patientQuery, [patientId], (err, patientResults) => {
    if (err) throw err;
    
    if (patientResults.length === 0) {
      req.flash("error_msg", "Patient not found");
      return res.redirect("/dashboard");
    }
    
    db.query(medicinesQuery, [patientId], (err, medicines) => {
      if (err) throw err;
      
      res.render("patient-details", {
        patient: patientResults[0],
        medicines,
        user: req.session.user
      });
    });
  });
});

app.get("/logout", checkAuth, (req, res) => {
  req.session.destroy((err) => {
    if (err) return res.send("Error logging out");
    res.redirect("/login");
  });
});

app.listen(port, () => {
  console.log(`🚀 Server running on http://localhost:${port}`);
});

// ==================== ADMIN ROUTES ====================

// Admin middleware
function checkAdmin(req, res, next) {
  if (!req.session.user) {
    return res.redirect("/login");
  }
  if (!req.session.user.is_admin) {
    req.flash("error_msg", "Access denied. Admin privileges required.");
    return res.redirect("/dashboard");
  }
  next();
}

// Admin Dashboard
app.get("/admin", checkAdmin, (req, res) => {
  const categoriesQuery = "SELECT COUNT(*) as count FROM disease_categories";
  const diseasesQuery = "SELECT COUNT(*) as count FROM diseases";
  const doctorsQuery = "SELECT COUNT(*) as count FROM doctors";
  const patientsQuery = "SELECT COUNT(*) as count FROM patients";
  
  db.query(categoriesQuery, (err, catResults) => {
    if (err) {
      console.error('Error fetching categories count:', err);
      return res.render("admin/dashboard", {
        user: req.session.user,
        stats: { categories: 0, diseases: 0, doctors: 0, patients: 0 }
      });
    }
    
    db.query(diseasesQuery, (err, disResults) => {
      if (err) {
        console.error('Error fetching diseases count:', err);
        return res.render("admin/dashboard", {
          user: req.session.user,
          stats: { 
            categories: catResults[0].count, 
            diseases: 0, 
            doctors: 0, 
            patients: 0 
          }
        });
      }
      
      db.query(doctorsQuery, (err, docResults) => {
        if (err) {
          console.error('Error fetching doctors count:', err);
          return res.render("admin/dashboard", {
            user: req.session.user,
            stats: { 
              categories: catResults[0].count, 
              diseases: disResults[0].count, 
              doctors: 0, 
              patients: 0 
            }
          });
        }
        
        db.query(patientsQuery, (err, patResults) => {
          if (err) {
            console.error('Error fetching patients count:', err);
            return res.render("admin/dashboard", {
              user: req.session.user,
              stats: { 
                categories: catResults[0].count, 
                diseases: disResults[0].count, 
                doctors: docResults[0].count, 
                patients: 0 
              }
            });
          }
          
          res.render("admin/dashboard", {
            user: req.session.user,
            stats: {
              categories: catResults[0].count,
              diseases: disResults[0].count,
              doctors: docResults[0].count,
              patients: patResults[0].count
            }
          });
        });
      });
    });
  });
});

// Admin Categories Management
app.get("/admin/categories", checkAdmin, (req, res) => {
  const query = `
    SELECT dc.*, COUNT(d.id) as disease_count 
    FROM disease_categories dc 
    LEFT JOIN diseases d ON dc.id = d.category_id 
    GROUP BY dc.id 
    ORDER BY dc.name ASC
  `;
  
  db.query(query, (err, categories) => {
    if (err) {
      console.error('Error fetching categories:', err);
      req.flash("error_msg", "Error loading categories");
      return res.redirect("/admin");
    }
    res.render("admin/categories", { 
      categories, 
      user: req.session.user 
    });
  });
});

// Add Category Form
app.get("/admin/categories/add", checkAdmin, (req, res) => {
  res.render("admin/add-category", { user: req.session.user });
});

// Add Category POST
app.post("/admin/categories/add", checkAdmin, (req, res) => {
  const { name, description } = req.body;
  
  if (!name || !description) {
    req.flash("error_msg", "Name and description are required");
    return res.redirect("/admin/categories/add");
  }
  
  db.query(
    "INSERT INTO disease_categories (name, description) VALUES (?, ?)",
    [name, description],
    (err, result) => {
      if (err) {
        console.error('Error adding category:', err);
        req.flash("error_msg", "Error adding category: " + err.message);
        return res.redirect("/admin/categories/add");
      }
      req.flash("success_msg", "Category added successfully!");
      res.redirect("/admin/categories");
    }
  );
});

// Delete Category
app.post("/admin/categories/delete/:id", checkAdmin, (req, res) => {
  const categoryId = req.params.id;
  
  db.query("DELETE FROM disease_categories WHERE id = ?", [categoryId], (err, result) => {
    if (err) {
      req.flash("error_msg", "Cannot delete category. It may have associated diseases.");
      return res.redirect("/admin/categories");
    }
    req.flash("success_msg", "Category deleted successfully!");
    res.redirect("/admin/categories");
  });
});

// Admin Diseases Management
app.get("/admin/diseases", checkAdmin, (req, res) => {
  const query = `
    SELECT d.*, dc.name as category_name, COUNT(p.id) as patient_count 
    FROM diseases d 
    JOIN disease_categories dc ON d.category_id = dc.id 
    LEFT JOIN patients p ON d.id = p.disease_id 
    GROUP BY d.id 
    ORDER BY dc.name ASC, d.name ASC
  `;
  
  db.query(query, (err, diseases) => {
    if (err) {
      console.error('Error fetching diseases:', err);
      req.flash("error_msg", "Error loading diseases");
      return res.redirect("/admin");
    }
    res.render("admin/diseases", { 
      diseases, 
      user: req.session.user 
    });
  });
});

// Add Disease Form
app.get("/admin/diseases/add", checkAdmin, (req, res) => {
  db.query("SELECT * FROM disease_categories ORDER BY name", (err, categories) => {
    if (err) {
      console.error('Error fetching categories:', err);
      req.flash("error_msg", "Error loading categories");
      return res.redirect("/admin/diseases");
    }
    res.render("admin/add-disease", { 
      categories, 
      user: req.session.user 
    });
  });
});

// Add Disease POST
app.post("/admin/diseases/add", checkAdmin, (req, res) => {
  const { name, description, category_id } = req.body;
  
  if (!name || !description || !category_id) {
    req.flash("error_msg", "All fields are required");
    return res.redirect("/admin/diseases/add");
  }
  
  db.query(
    "INSERT INTO diseases (name, description, category_id) VALUES (?, ?, ?)",
    [name, description, category_id],
    (err, result) => {
      if (err) {
        console.error('Error adding disease:', err);
        req.flash("error_msg", "Error adding disease: " + err.message);
        return res.redirect("/admin/diseases/add");
      }
      req.flash("success_msg", "Disease added successfully!");
      res.redirect("/admin/diseases");
    }
  );
});

// Delete Disease
app.post("/admin/diseases/delete/:id", checkAdmin, (req, res) => {
  const diseaseId = req.params.id;
  
  db.query("DELETE FROM diseases WHERE id = ?", [diseaseId], (err, result) => {
    if (err) {
      req.flash("error_msg", "Cannot delete disease. It may have associated patients.");
      return res.redirect("/admin/diseases");
    }
    req.flash("success_msg", "Disease deleted successfully!");
    res.redirect("/admin/diseases");
  });
});

// Admin Notices Management
app.get("/admin/notices", checkAdmin, (req, res) => {
  const query = `
    SELECT n.*, d.name as created_by_name 
    FROM notices n 
    JOIN doctors d ON n.created_by = d.id 
    ORDER BY n.created_at DESC
  `;
  
  db.query(query, (err, notices) => {
    if (err) {
      console.error('Error fetching notices:', err);
      req.flash("error_msg", "Error loading notices");
      return res.redirect("/admin");
    }
    res.render("admin/notices", { 
      notices, 
      user: req.session.user 
    });
  });
});

// Add Notice Form
app.get("/admin/notices/add", checkAdmin, (req, res) => {
  res.render("admin/add-notice", { user: req.session.user });
});

// Add Notice POST
app.post("/admin/notices/add", checkAdmin, (req, res) => {
  const { title, content } = req.body;
  
  if (!title || !content) {
    req.flash("error_msg", "Title and content are required");
    return res.redirect("/admin/notices/add");
  }
  
  db.query(
    "INSERT INTO notices (title, content, created_by) VALUES (?, ?, ?)",
    [title, content, req.session.user.id],
    (err, result) => {
      if (err) {
        console.error('Error adding notice:', err);
        req.flash("error_msg", "Error adding notice: " + err.message);
        return res.redirect("/admin/notices/add");
      }
      req.flash("success_msg", "Notice added successfully!");
      res.redirect("/admin/notices");
    }
  );
});

// Delete Notice
app.post("/admin/notices/delete/:id", checkAdmin, (req, res) => {
  const noticeId = req.params.id;
  
  db.query("DELETE FROM notices WHERE id = ?", [noticeId], (err, result) => {
    if (err) {
      req.flash("error_msg", "Error deleting notice: " + err.message);
      return res.redirect("/admin/notices");
    }
    req.flash("success_msg", "Notice deleted successfully!");
    res.redirect("/admin/notices");
  });
});

// Admin Doctors Management
app.get("/admin/doctors", checkAdmin, (req, res) => {
  const query = `
    SELECT d.*, 
           (SELECT COUNT(*) FROM patients WHERE doctor_id = d.id) as patient_count,
           (SELECT COUNT(*) FROM doctor_invitations WHERE invited_by = d.id AND is_used = false AND expires_at > NOW()) as pending_invitations
    FROM doctors d 
    ORDER BY d.created_at DESC
  `;
  
  db.query(query, (err, doctors) => {
    if (err) {
      console.error('Error fetching doctors:', err);
      req.flash("error_msg", "Error loading doctors");
      return res.redirect("/admin");
    }
    res.render("admin/doctors", { 
      doctors, 
      user: req.session.user 
    });
  });
});

// Add Doctor Form
app.get("/admin/doctors/add", checkAdmin, (req, res) => {
  res.render("admin/add-doctor", { user: req.session.user });
});

// Invite Doctor POST
app.post("/admin/doctors/invite", checkAdmin, async (req, res) => {
  const { email } = req.body;
  
  if (!email) {
    req.flash("error_msg", "Email address is required");
    return res.redirect("/admin/doctors/add");
  }

  // Check if email already exists as a doctor
  db.query("SELECT id FROM doctors WHERE email = ?", [email], async (err, results) => {
    if (err) {
      console.error('Error checking existing doctor:', err);
      req.flash("error_msg", "Error checking email");
      return res.redirect("/admin/doctors/add");
    }

    if (results.length > 0) {
      req.flash("error_msg", "A doctor with this email already exists");
      return res.redirect("/admin/doctors/add");
    }

    // Check if there's a pending invitation
    db.query("SELECT id FROM doctor_invitations WHERE email = ? AND is_used = false AND expires_at > NOW()", [email], async (err, invitationResults) => {
      if (err) {
        console.error('Error checking pending invitations:', err);
        req.flash("error_msg", "Error checking pending invitations");
        return res.redirect("/admin/doctors/add");
      }

      if (invitationResults.length > 0) {
        req.flash("error_msg", "An invitation has already been sent to this email recently");
        return res.redirect("/admin/doctors/add");
      }

      // Generate OTP and create invitation
      const otp = generateOTP();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours from now

      db.query(
        "INSERT INTO doctor_invitations (email, otp, invited_by, expires_at) VALUES (?, ?, ?, ?)",
        [email, otp, req.session.user.id, expiresAt],
        async (err, result) => {
          if (err) {
            console.error('Error creating invitation:', err);
            req.flash("error_msg", "Error creating invitation");
            return res.redirect("/admin/doctors/add");
          }

          // Send invitation email
          const emailSent = await sendInvitationEmail(email, otp, req.session.user.name);

          if (emailSent) {
            req.flash("success_msg", `Invitation sent successfully to ${email}! The OTP is: ${otp}`);
          } else {
            req.flash("error_msg", "Invitation created but failed to send email. Please check email configuration.");
          }

          res.redirect("/admin/doctors");
        }
      );
    });
  });
});

// Delete Doctor (Admin only)
app.post("/admin/doctors/delete/:id", checkAdmin, (req, res) => {
  const doctorId = req.params.id;
  
  // Prevent admin from deleting themselves
  if (parseInt(doctorId) === req.session.user.id) {
    req.flash("error_msg", "You cannot delete your own account");
    return res.redirect("/admin/doctors");
  }
  
  db.query("DELETE FROM doctors WHERE id = ?", [doctorId], (err, result) => {
    if (err) {
      req.flash("error_msg", "Cannot delete doctor. They may have associated patients.");
      return res.redirect("/admin/doctors");
    }
    req.flash("success_msg", "Doctor deleted successfully!");
    res.redirect("/admin/doctors");
  });
});

// Edit Patient Form
app.get("/patient/edit/:id", checkAuth, (req, res) => {
  const patientId = req.params.id;
  
  const patientQuery = "SELECT * FROM patients WHERE id = ?";
  
  db.query(patientQuery, [patientId], (err, patientResults) => {
    if (err) throw err;
    
    if (patientResults.length === 0) {
      req.flash("error_msg", "Patient not found");
      return res.redirect("/dashboard");
    }
    
    res.render("edit-patient", {
      patient: patientResults[0],
      user: req.session.user
    });
  });
});

// Edit Patient POST
// Edit Patient POST - UPDATE THIS ROUTE
app.post("/patient/edit/:id", checkAuth, (req, res) => {
  const patientId = req.params.id;
  const { name, age, history, treatment_status } = req.body;
  
  // First get the current disease_id to clear cache
  db.query("SELECT disease_id FROM patients WHERE id = ?", [patientId], (err, currentPatient) => {
    if (err) throw err;
    
    if (currentPatient.length === 0) {
      req.flash("error_msg", "Patient not found");
      return res.redirect("/dashboard");
    }
    
    const currentDiseaseId = currentPatient[0].disease_id;
    
    // Update the patient
    db.query(
      "UPDATE patients SET name = ?, age = ?, history = ?, treatment_status = ? WHERE id = ?",
      [name, age, history, treatment_status, patientId],
      (err, result) => {
        if (err) throw err;
        
        // Clear Gemini cache for this disease
        geminiService.clearCacheForDisease(currentDiseaseId);
        
        req.flash("success_msg", "Patient updated successfully!");
        res.redirect(`/patient/${patientId}`);
      }
    );
  });
});

// Edit Medicine Form - ADD THIS NEW ROUTE
app.get("/medicine/edit/:id", checkAuth, (req, res) => {
  const medicineId = req.params.id;
  
  const medicineQuery = `
    SELECT m.*, p.name as patient_name, p.disease_id 
    FROM medicines m 
    JOIN patients p ON m.patient_id = p.id 
    WHERE m.id = ?
  `;
  
  db.query(medicineQuery, [medicineId], (err, medicineResults) => {
    if (err) throw err;
    
    if (medicineResults.length === 0) {
      req.flash("error_msg", "Medicine not found");
      return res.redirect("/dashboard");
    }
    
    res.render("edit-medicine", {
      medicine: medicineResults[0],
      user: req.session.user
    });
  });
});

// Edit Medicine POST - ADD THIS NEW ROUTE
app.post("/medicine/edit/:id", checkAuth, (req, res) => {
  const medicineId = req.params.id;
  const { name, dosage, start_date, end_date, response } = req.body;
  
  // First get the current patient and disease info
  const getCurrentInfoQuery = `
    SELECT p.disease_id, m.patient_id 
    FROM medicines m 
    JOIN patients p ON m.patient_id = p.id 
    WHERE m.id = ?
  `;
  
  db.query(getCurrentInfoQuery, [medicineId], (err, currentInfo) => {
    if (err) throw err;
    
    if (currentInfo.length === 0) {
      req.flash("error_msg", "Medicine not found");
      return res.redirect("/dashboard");
    }
    
    const diseaseId = currentInfo[0].disease_id;
    
    // Handle empty end_date (convert to null)
    const endDateValue = end_date ? end_date : null;
    
    // Update the medicine
    db.query(
      "UPDATE medicines SET name = ?, dosage = ?, start_date = ?, end_date = ?, response = ? WHERE id = ?",
      [name, dosage, start_date, endDateValue, response, medicineId],
      (err, result) => {
        if (err) {
          console.error('Error updating medicine:', err);
          req.flash("error_msg", "Error updating medicine: " + err.message);
          return res.redirect(`/medicine/edit/${medicineId}`);
        }
        
        // Clear Gemini cache for this disease
        geminiService.clearCacheForDisease(diseaseId);
        
        req.flash("success_msg", "Medicine updated successfully!");
        res.redirect(`/disease/${diseaseId}`);
      }
    );
  });
});


// Delete Medicine - ADD THIS NEW ROUTE
app.post("/medicine/delete/:id", checkAuth, (req, res) => {
  const medicineId = req.params.id;
  
  // First get the disease_id to clear cache
  const getDiseaseQuery = `
    SELECT p.disease_id 
    FROM medicines m 
    JOIN patients p ON m.patient_id = p.id 
    WHERE m.id = ?
  `;
  
  db.query(getDiseaseQuery, [medicineId], (err, result) => {
    if (err) throw err;
    
    if (result.length === 0) {
      req.flash("error_msg", "Medicine not found");
      return res.redirect("/dashboard");
    }
    
    const diseaseId = result[0].disease_id;
    
    // Delete the medicine
    db.query("DELETE FROM medicines WHERE id = ?", [medicineId], (err, deleteResult) => {
      if (err) {
        req.flash("error_msg", "Error deleting medicine");
        return res.redirect("/dashboard");
      }
      
      // Clear Gemini cache for this disease
      geminiService.clearCacheForDisease(diseaseId);
      
      req.flash("success_msg", "Medicine deleted successfully!");
      res.redirect(`/disease/${diseaseId}`);
    });
  });
});