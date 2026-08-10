import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Loader from "../components/Loader";
import AuthHero from "../components/AuthHero";
import GoogleSignInButton from "../components/GoogleSignInButton";
import { useAuth } from "../contexts/AuthContext";

const Register = () => {
  const [formData, setFormData] = useState({
    username: "",
    mobileNumber: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState(0);
  const navigate = useNavigate();

  // Same fix as Login: go through the context so `user` / `isAuthenticated`
  // are populated before we navigate. PublicRoute handles the
  // already-signed-in redirect.
  const { register, loginWithGoogle } = useAuth();

  const calculatePasswordStrength = (password) => {
    let strength = 0;
    if (password.length >= 6) strength++;
    if (password.length >= 10) strength++;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) strength++;
    if (/\d/.test(password)) strength++;
    if (/[^a-zA-Z0-9]/.test(password)) strength++;
    return Math.min(strength, 4);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
    if (name === "password") setPasswordStrength(calculatePasswordStrength(value));
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (formData.password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    if (!/^\d{10}$/.test(formData.mobileNumber)) {
      setError("Please enter a valid 10-digit mobile number");
      return;
    }

    if (formData.username.trim().length < 3) {
      setError("Username must be at least 3 characters");
      return;
    }

    setLoading(true);
    const result = await register({
      username: formData.username.trim(),
      mobileNumber: formData.mobileNumber,
      password: formData.password,
    });
    setLoading(false);

    if (result.success) {
      navigate("/dashboard", { replace: true });
    } else {
      setError(result.error || "Registration failed. Please try again.");
    }
  };

  const handleGoogleCredential = async (credential) => {
    setError("");
    setLoading(true);
    const result = await loginWithGoogle(credential);
    setLoading(false);

    if (result.success) {
      navigate("/dashboard", { replace: true });
    } else {
      setError(result.error || "Google Sign-Up failed. Please try again.");
    }
  };

  const strengthColors = ["#ef4444", "#f59e0b", "#eab308", "#38bdf8", "#22c55e"];
  const strengthTexts = ["Weak", "Fair", "Good", "Strong", "Very strong"];
  const strengthColor = strengthColors[passwordStrength] || strengthColors[0];
  const strengthText = strengthTexts[passwordStrength] || strengthTexts[0];

  return (
    <>
      {loading && <Loader message="Creating your account…" />}

      <div className="auth-container">
        <AuthHero />

        <div className="auth-panel">
          <div className="auth-card">
            <div className="auth-brand">
              <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" fill="currentColor" />
                <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" fill="currentColor" />
              </svg>
            </div>

            <h1>
              Create your <span>Vaani</span> account
            </h1>
            <p className="subtitle">
              Start connecting in seconds. No language barriers, no friction.
            </p>

            {error && (
              <div className="error-message">
                <svg
                  style={{ display: "inline-block", marginRight: 8, verticalAlign: "middle" }}
                  width="18" height="18" viewBox="0 0 24 24" fill="currentColor"
                >
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
                </svg>
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label htmlFor="username">Username</label>
                <input
                  type="text"
                  id="username"
                  name="username"
                  value={formData.username}
                  onChange={handleChange}
                  required
                  placeholder="Choose a unique username"
                  autoComplete="username"
                  minLength="3"
                />
              </div>

              <div className="form-group">
                <label htmlFor="mobileNumber">Mobile number</label>
                <input
                  type="tel"
                  id="mobileNumber"
                  name="mobileNumber"
                  value={formData.mobileNumber}
                  onChange={handleChange}
                  required
                  placeholder="10-digit mobile number"
                  pattern="[0-9]{10}"
                  autoComplete="tel"
                />
              </div>

              <div className="form-group">
                <label htmlFor="password">Password</label>
                <div style={{ position: "relative" }}>
                  <input
                    type={showPassword ? "text" : "password"}
                    id="password"
                    name="password"
                    value={formData.password}
                    onChange={handleChange}
                    required
                    placeholder="At least 6 characters"
                    autoComplete="new-password"
                    minLength="6"
                    style={{ paddingRight: "3rem" }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    style={{
                      position: "absolute",
                      right: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      padding: 4,
                      color: "var(--text-muted)",
                      transition: "color 0.2s",
                      display: "flex",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = "var(--primary-hover)")}
                    onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                  >
                    {showPassword ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>

                {formData.password && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                      {[0, 1, 2, 3].map((i) => (
                        <div
                          key={i}
                          style={{
                            flex: 1,
                            height: 3,
                            borderRadius: 2,
                            background: i < passwordStrength ? strengthColor : "rgba(148, 163, 184, 0.2)",
                            transition: "background 0.3s ease",
                          }}
                        />
                      ))}
                    </div>
                    <p style={{ fontSize: "0.72rem", color: strengthColor, margin: 0, letterSpacing: "0.02em" }}>
                      Password strength: {strengthText}
                    </p>
                  </div>
                )}
              </div>

              <button type="submit" disabled={loading} className="auth-button">
                {loading ? "Creating account…" : "Create account"}
                {!loading && (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                )}
              </button>
            </form>

            <GoogleSignInButton
              onCredential={handleGoogleCredential}
              text="signup_with"
              disabled={loading}
            />

            <p className="auth-link">
              Already have an account? <Link to="/login">Sign in</Link>
            </p>

            <p
              style={{
                marginTop: "1.5rem",
                fontSize: "0.75rem",
                color: "var(--text-dim)",
                textAlign: "center",
                lineHeight: 1.55,
              }}
            >
              By creating an account, you agree to our{" "}
              <a href="#" style={{ color: "var(--primary-hover)", textDecoration: "none", fontWeight: 500 }}>
                Terms
              </a>{" "}
              &amp;{" "}
              <a href="#" style={{ color: "var(--primary-hover)", textDecoration: "none", fontWeight: 500 }}>
                Privacy Policy
              </a>
              .
            </p>
          </div>
        </div>
      </div>
    </>
  );
};

export default Register;
