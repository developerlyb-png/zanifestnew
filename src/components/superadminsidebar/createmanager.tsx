"use client"
import React, { useEffect, useRef, useState } from "react";
import styles from "@/styles/components/superadminsidebar/createmanager.module.css";
import {
  FiEye,
  FiEyeOff,
  FiUser,
  FiMapPin,
  FiUsers,
  FiCreditCard,
  FiShield,
  FiUploadCloud,
  FiCheckCircle,
  FiLoader,
} from "react-icons/fi";
import axios from "axios";

interface CreateManagerProps {
  mode?: "create" | "edit";
  initialData?: any;
  onSuccess?: () => void;
  onCancel?: () => void;
}

/* ---------- Small presentational helpers ---------- */

interface UploadFieldProps {
  label: string;
  name: string;
  accept?: string;
  hasExisting?: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const UploadField: React.FC<UploadFieldProps> = ({ label, name, accept, hasExisting, onChange }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>("");

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileName(e.target.files?.[0]?.name || "");
    onChange(e);
  };

  const done = !!fileName || !!hasExisting;

  return (
    <>
      <button
        type="button"
        className={`${styles.upload} ${done ? styles.uploadDone : ""}`}
        onClick={() => fileInputRef.current?.click()}
      >
        <span className={styles.uploadIcon}>
          {done ? <FiCheckCircle /> : <FiUploadCloud />}
        </span>
        <span className={styles.uploadText}>
          <span className={styles.uploadTitle}>
            {fileName || (hasExisting ? `${label} uploaded` : label)}
          </span>
          <span className={styles.uploadHint}>
            {done ? "Click to replace" : "Image or PDF, up to 5 MB"}
          </span>
        </span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        name={name}
        accept={accept}
        style={{ display: "none" }}
        onChange={handleFileChange}
      />
    </>
  );
};

const Section: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}> = ({ icon, title, subtitle, children }) => (
  <section className={styles.section}>
    <header className={styles.sectionHeader}>
      <span className={styles.sectionIcon}>{icon}</span>
      <div>
        <h3 className={styles.sectionTitle}>{title}</h3>
        {subtitle && <p className={styles.sectionSubtitle}>{subtitle}</p>}
      </div>
    </header>
    {children}
  </section>
);

const Field: React.FC<{
  label: string;
  required?: boolean;
  span?: 2 | 3;
  children: React.ReactNode;
}> = ({ label, required, span, children }) => (
  <div
    className={`${styles.field} ${span === 2 ? styles.span2 : ""} ${span === 3 ? styles.span3 : ""}`}
  >
    <label className={styles.label}>
      {label}
      {required && <span className={styles.req}>*</span>}
    </label>
    {children}
  </div>
);

const ROLES = [
  { value: "national", title: "National Manager", desc: "Top level, oversees all states" },
  { value: "state", title: "State Manager", desc: "Reports to a national manager" },
  { value: "district", title: "District Manager", desc: "Reports to a state manager" },
];

/* ---------- Main form ---------- */

const CreateManager: React.FC<CreateManagerProps> = ({ mode = "create", initialData, onSuccess, onCancel }) => {
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    managerId: "",
    dateOfJoining: "",
    password: "",
    pinCode: "",
    city: "",
    district: "",
    state: "",
    managerPanNumber: "",
    managerAadharNumber: "",
    nomineeName: "",
    nomineeRelation: "",
    nomineePanNumber: "",
    nomineeAadharNumber: "",
    accountHoldername: "",
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    branchLoaction: "",
    category: "",
    assignedTo: "",
  });

  const [attachments, setAttachments] = useState({
    managerPanAttachment: "",
    managerAadharAttachment: "",
    nomineePanAttachment: "",
    nomineeAadharAttachment: "",
    cancelledChequeAttachment: "",
  });

  const [assignedToOptions, setAssignedToOptions] = useState([]);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);

  // Prefill when in edit mode
  useEffect(() => {
    if (mode === "edit" && initialData) {
      setFormData((prev) => ({
        ...prev,
        firstName: initialData.firstName || "",
        lastName: initialData.lastName || "",
        email: initialData.email || "",
        phone: initialData.phone || "",
        managerId: initialData.managerId || "",
        dateOfJoining: initialData.dateOfJoining
          ? new Date(initialData.dateOfJoining).toISOString().slice(0, 10)
          : "",
        pinCode: initialData.pinCode || "",
        city: initialData.city || "",
        district: initialData.district || "",
        state: initialData.state || "",
        managerPanNumber: initialData.managerPanNumber || "",
        managerAadharNumber: initialData.managerAadharNumber || "",
        nomineeName: initialData.nomineeName || "",
        nomineeRelation: initialData.nomineeRelation || "",
        nomineePanNumber: initialData.nomineePanNumber || "",
        nomineeAadharNumber: initialData.nomineeAadharNumber || "",
        accountHoldername: initialData.accountHoldername || "",
        bankName: initialData.bankName || "",
        accountNumber: initialData.accountNumber || "",
        ifscCode: initialData.ifscCode || "",
        branchLoaction: initialData.branchLoaction || "",
        category: initialData.category || "national",
        assignedTo: initialData.assignedTo || "",
      }));

      setAttachments({
        managerPanAttachment: initialData.managerPanAttachment || "",
        managerAadharAttachment: initialData.managerAadharAttachment || "",
        nomineePanAttachment: initialData.nomineePanAttachment || "",
        nomineeAadharAttachment: initialData.nomineeAadharAttachment || "",
        cancelledChequeAttachment: initialData.cancelledChequeAttachment || "",
      });
    }
  }, [mode, initialData]);

  useEffect(() => {
    const fetchManagers = async () => {
      if (formData.category === "state") {
        const res = await fetch("/api/manager/byCategory?category=national");
        setAssignedToOptions(await res.json());
      } else if (formData.category === "district") {
        const res = await fetch("/api/manager/byCategory?category=state");
        setAssignedToOptions(await res.json());
      } else {
        setAssignedToOptions([]);
      }
    };
    fetchManagers();
  }, [formData.category]);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    let updatedValue = value;

    if (name === "pinCode") {
      updatedValue = value.replace(/\D/g, "").slice(0, 6);
    }
    if (name === "managerPanNumber" || name === "nomineePanNumber") {
      updatedValue = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
    }
    if (name === "ifscCode") {
      updatedValue = value.toUpperCase().slice(0, 11);
    }
    if (name === "accountNumber") {
      updatedValue = value.replace(/[^0-9]/g, "");
    }
    if (name === "managerAadharNumber" || name === "nomineeAadharNumber") {
      updatedValue = value
        .replace(/\D/g, "")
        .slice(0, 12)
        .replace(/(.{4})/g, "$1 ")
        .trim();
    }
    if (
      (name === "managerId" ||
        name === "firstName" ||
        name === "lastName" ||
        name === "state" ||
        name === "district") &&
      value.length > 0
    ) {
      updatedValue = updatedValue.charAt(0).toUpperCase() + updatedValue.slice(1);
    }

    setFormData((prev) => ({ ...prev, [name]: updatedValue }));
  };

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
    });

  const MAX_FILE_SIZE_MB = 5;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, files } = e.target;
    if (files && files[0]) {
      const file = files[0];

      if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
        alert(`File size should be less than ${MAX_FILE_SIZE_MB}MB`);
        return;
      }
      if (!file.type.match(/(image|pdf)/)) {
        alert("Only images or PDFs are allowed");
        return;
      }

      const base64 = await fileToBase64(file);
      setAttachments((prev) => ({ ...prev, [name]: base64 }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...formData, ...attachments };

    if (mode === "create") {
      const labels: Record<string, string> = {
        managerId: "Employee Code",
        firstName: "First Name",
        lastName: "Last Name",
        email: "Email",
        phone: "Phone Number",
        password: "Password",
        pinCode: "Pincode",
        city: "City",
        district: "District",
        state: "State",
        category: "Manager Role (National / State / District)",
      };
      const missing = Object.keys(labels).filter(
        (k) => !String((formData as any)[k] ?? "").trim()
      );
      if (
        (formData.category === "state" || formData.category === "district") &&
        !formData.assignedTo
      ) {
        missing.push("assignedTo");
        labels.assignedTo = "Assign To";
      }
      if (missing.length) {
        alert(`Please fill in: ${missing.map((k) => labels[k]).join(", ")}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "create") {
        const res = await axios.post("/api/createmanager", payload, {
          headers: { "Content-Type": "application/json" },
        });
        if (res.status === 200 || res.status === 201) {
          alert("Manager created successfully!");
          onSuccess?.();
        } else {
          alert("Error creating manager.");
        }
      } else {
        await axios.patch("/api/manager/updatemanager", payload, {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("managerToken")}`,
          },
        });
        alert("Profile updated successfully!");
        onSuccess?.();
      }
    } catch (err: any) {
      const serverMsg = err?.response?.data?.message;
      console.warn("Submission error:", serverMsg || err?.message);
      alert(
        serverMsg ||
          (mode === "create" ? "Failed to create manager." : "Failed to update profile.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = (value: string) => {
    setFormData((prev) => ({
      ...prev,
      category: value,
      assignedTo: prev.category === value ? prev.assignedTo : "",
    }));
  };

  const handlePincodeChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/[^0-9]/g, "").slice(0, 6);
    setFormData((prev) => ({ ...prev, pinCode: value }));

    if (value.length === 6) {
      setPinLoading(true);
      try {
        const res = await fetch(`https://api.postalpincode.in/pincode/${value}`);
        const data = await res.json();
        if (data[0]?.Status === "Success") {
          const postOffice = data[0]?.PostOffice?.[0];
          setFormData((prev) => ({
            ...prev,
            city: postOffice?.District || "",
            district: postOffice?.Name || "",
            state: postOffice?.State || "",
          }));
        } else {
          console.warn("Invalid pincode or no data found");
        }
      } catch (error) {
        console.warn("Error fetching city/state from pincode:", error);
      } finally {
        setPinLoading(false);
      }
    }
  };

  const isEdit = mode === "edit";

  return (
    <div className={styles.container}>
      <div className={styles.pageHeader}>
        <h2 className={styles.heading}>
          {isEdit ? "Edit Manager Profile" : "Create Manager"}
        </h2>
        <p className={styles.headingSub}>
          {isEdit
            ? "Update the manager's details. Employee code and email can't be changed."
            : "Fields marked with * are required."}
        </p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {/* ---------- Role ---------- */}
        <Section icon={<FiShield />} title="Manager Role" subtitle="Choose the level this manager works at.">
          <div className={styles.roleGrid}>
            {ROLES.map((r) => (
              <label
                key={r.value}
                className={`${styles.roleCard} ${formData.category === r.value ? styles.roleCardActive : ""}`}
              >
                <input
                  type="radio"
                  name="managerRole"
                  value={r.value}
                  checked={formData.category === r.value}
                  onChange={() => handleRoleChange(r.value)}
                />
                <span className={styles.roleTitle}>{r.title}</span>
                <span className={styles.roleDesc}>{r.desc}</span>
              </label>
            ))}
          </div>

          {(formData.category === "state" || formData.category === "district") && (
            <div className={styles.grid} style={{ marginTop: 16 }}>
              <Field
                label={`Assign To (${formData.category === "state" ? "National" : "State"} Manager)`}
                required
                span={2}
              >
                <select
                  name="assignedTo"
                  value={formData.assignedTo}
                  onChange={handleChange}
                  className={styles.input}
                >
                  <option value="">Select a manager</option>
                  {assignedToOptions.map((manager: any) => (
                    <option key={manager._id} value={manager._id}>
                      {manager.managerId} - {manager.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
        </Section>

        {/* ---------- Basic ---------- */}
        <Section icon={<FiUser />} title="Basic Details">
          <div className={styles.grid}>
            <Field label="Employee Code" required>
              <input
                type="text"
                name="managerId"
                value={formData.managerId}
                onChange={handleChange}
                className={styles.input}
                placeholder="e.g. ZM1023"
                disabled={isEdit}
              />
            </Field>
            <Field label="First Name" required>
              <input
                type="text"
                name="firstName"
                value={formData.firstName}
                onChange={handleChange}
                className={styles.input}
                placeholder="First name"
              />
            </Field>
            <Field label="Last Name" required>
              <input
                type="text"
                name="lastName"
                value={formData.lastName}
                onChange={handleChange}
                className={styles.input}
                placeholder="Last name"
              />
            </Field>

            <Field label="Email" required>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                className={styles.input}
                placeholder="name@example.com"
                disabled={isEdit}
              />
            </Field>
            <Field label="Phone Number" required>
              <div className={styles.prefixWrap}>
                <span className={styles.prefix}>+91</span>
                <input
                  type="text"
                  inputMode="numeric"
                  name="phone"
                  value={formData.phone}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "").slice(0, 10);
                    setFormData((prev) => ({ ...prev, phone: value }));
                  }}
                  className={`${styles.input} ${styles.inputWithPrefix}`}
                  placeholder="10-digit mobile"
                />
              </div>
            </Field>
            <Field label="Password" required={!isEdit}>
              <div className={styles.passwordWrap}>
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  className={styles.input}
                  placeholder={isEdit ? "Leave blank to keep current" : "Create a password"}
                />
                <button
                  type="button"
                  className={styles.eyeBtn}
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <FiEyeOff /> : <FiEye />}
                </button>
              </div>
            </Field>

            <Field label="Date of Joining">
              <input
                type="date"
                name="dateOfJoining"
                value={formData.dateOfJoining}
                onChange={handleChange}
                className={styles.input}
              />
            </Field>
          </div>
        </Section>

        {/* ---------- Address & KYC ---------- */}
        <Section
          icon={<FiMapPin />}
          title="Address & KYC"
          subtitle="Enter the pincode to fill city, district and state automatically."
        >
          <div className={styles.grid}>
            <Field label="Pincode" required>
              <div className={styles.passwordWrap}>
                <input
                  type="text"
                  inputMode="numeric"
                  name="pinCode"
                  value={formData.pinCode}
                  onChange={handlePincodeChange}
                  className={styles.input}
                  placeholder="6-digit pincode"
                />
                {pinLoading && (
                  <span className={styles.inlineSpinner}>
                    <FiLoader />
                  </span>
                )}
              </div>
            </Field>
            <Field label="City" required>
              <input
                type="text"
                name="city"
                value={formData.city}
                onChange={handleChange}
                className={styles.input}
                placeholder="City"
              />
            </Field>
            <Field label="District" required>
              <input
                type="text"
                name="district"
                value={formData.district}
                onChange={handleChange}
                className={styles.input}
                placeholder="District"
              />
            </Field>
            <Field label="State" required>
              <input
                type="text"
                name="state"
                value={formData.state}
                onChange={handleChange}
                className={styles.input}
                placeholder="State"
              />
            </Field>
          </div>

          <div className={styles.kycGrid}>
            <div className={styles.kycCard}>
              <Field label="PAN Number">
                <input
                  type="text"
                  name="managerPanNumber"
                  value={formData.managerPanNumber}
                  onChange={handleChange}
                  className={`${styles.input} ${styles.mono}`}
                  placeholder="ABCDE1234F"
                />
              </Field>
              <UploadField
                label="Upload PAN card"
                name="managerPanAttachment"
                accept="image/*,application/pdf"
                hasExisting={!!attachments.managerPanAttachment}
                onChange={handleFileChange}
              />
            </div>
            <div className={styles.kycCard}>
              <Field label="Aadhaar Number">
                <input
                  type="text"
                  inputMode="numeric"
                  name="managerAadharNumber"
                  value={formData.managerAadharNumber}
                  onChange={handleChange}
                  className={`${styles.input} ${styles.mono}`}
                  placeholder="1234 5678 9012"
                />
              </Field>
              <UploadField
                label="Upload Aadhaar card"
                name="managerAadharAttachment"
                accept="image/*,application/pdf"
                hasExisting={!!attachments.managerAadharAttachment}
                onChange={handleFileChange}
              />
            </div>
          </div>
        </Section>

        {/* ---------- Nominee ---------- */}
        <Section icon={<FiUsers />} title="Nominee Details">
          <div className={styles.grid}>
            <Field label="Nominee Name">
              <input
                type="text"
                name="nomineeName"
                value={formData.nomineeName}
                onChange={handleChange}
                className={styles.input}
                placeholder="Full name"
              />
            </Field>
            <Field label="Relation">
              <input
                type="text"
                name="nomineeRelation"
                value={formData.nomineeRelation}
                onChange={handleChange}
                className={styles.input}
                placeholder="e.g. Spouse, Father"
              />
            </Field>
          </div>

          <div className={styles.kycGrid}>
            <div className={styles.kycCard}>
              <Field label="Nominee PAN Number">
                <input
                  type="text"
                  name="nomineePanNumber"
                  value={formData.nomineePanNumber}
                  onChange={handleChange}
                  className={`${styles.input} ${styles.mono}`}
                  placeholder="ABCDE1234F"
                />
              </Field>
              <UploadField
                label="Upload nominee PAN"
                name="nomineePanAttachment"
                accept="image/*,application/pdf"
                hasExisting={!!attachments.nomineePanAttachment}
                onChange={handleFileChange}
              />
            </div>
            <div className={styles.kycCard}>
              <Field label="Nominee Aadhaar Number">
                <input
                  type="text"
                  inputMode="numeric"
                  name="nomineeAadharNumber"
                  value={formData.nomineeAadharNumber || ""}
                  onChange={handleChange}
                  className={`${styles.input} ${styles.mono}`}
                  placeholder="1234 5678 9012"
                />
              </Field>
              <UploadField
                label="Upload nominee Aadhaar"
                name="nomineeAadharAttachment"
                accept="image/*,application/pdf"
                hasExisting={!!attachments.nomineeAadharAttachment}
                onChange={handleFileChange}
              />
            </div>
          </div>
        </Section>

        {/* ---------- Bank ---------- */}
        <Section icon={<FiCreditCard />} title="Bank Details" subtitle="Used for commission payouts.">
          <div className={styles.grid}>
            <Field label="Account Holder Name">
              <input
                type="text"
                name="accountHoldername"
                value={formData.accountHoldername}
                onChange={handleChange}
                className={styles.input}
                placeholder="As per bank records"
              />
            </Field>
            <Field label="Bank Name">
              <input
                type="text"
                name="bankName"
                value={formData.bankName}
                onChange={handleChange}
                className={styles.input}
                placeholder="e.g. HDFC Bank"
              />
            </Field>
            <Field label="Account Number">
              <input
                type="text"
                inputMode="numeric"
                name="accountNumber"
                value={formData.accountNumber}
                onChange={handleChange}
                className={`${styles.input} ${styles.mono}`}
                placeholder="Account number"
              />
            </Field>
            <Field label="IFSC Code">
              <input
                type="text"
                name="ifscCode"
                value={formData.ifscCode}
                onChange={handleChange}
                className={`${styles.input} ${styles.mono}`}
                placeholder="HDFC0001234"
              />
            </Field>
            <Field label="Branch Location">
              <input
                type="text"
                name="branchLoaction"
                value={formData.branchLoaction}
                onChange={handleChange}
                className={styles.input}
                placeholder="Branch"
              />
            </Field>
            <Field label="Cancelled Cheque (optional)">
              <UploadField
                label="Upload cheque"
                name="cancelledChequeAttachment"
                accept="image/*,application/pdf"
                hasExisting={!!attachments.cancelledChequeAttachment}
                onChange={handleFileChange}
              />
            </Field>
          </div>
        </Section>

        {/* ---------- Actions ---------- */}
        <div className={styles.actionRow}>
          {onCancel && (
            <button type="button" className={styles.secondaryButton} onClick={onCancel} disabled={submitting}>
              Cancel
            </button>
          )}
          <button type="submit" className={styles.submitButton} disabled={submitting}>
            {submitting ? (isEdit ? "Updating…" : "Creating…") : isEdit ? "Update Manager" : "Create Manager"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default CreateManager;
