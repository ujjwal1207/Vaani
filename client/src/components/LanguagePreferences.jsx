import React, { useState, useEffect } from "react";
import Select from "react-select";
import axios from "axios";
import {
  FALLBACK_LANGUAGE_OPTIONS,
  SUPPORTED_LANGUAGE_CODES,
  normalizeSupportedLanguageCode,
} from "../constants/supportedLanguages";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5001";

export const LanguagePreferences = ({ selectedLanguage, onLanguageChange }) => {
  const [languages, setLanguages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [changingLanguage, setChangingLanguage] = useState(false);

  useEffect(() => {
    const fetchLanguages = async () => {
      try {
        const response = await axios.get(`${API_URL}/api/translator/languages`);
        // Keep the dropdown aligned with supported speech languages only.
        const formattedLanguages = Object.entries(response.data)
          .filter(([code]) =>
            SUPPORTED_LANGUAGE_CODES.has(
              String(code || "")
                .toLowerCase()
                .split("-")[0]
            )
          )
          .map(([code, details]) => {
            const normalizedCode = normalizeSupportedLanguageCode(code);
            return {
              value: normalizedCode,
              label: details.name,
              nativeName: details.nativeName,
            };
          })
          .sort((a, b) => a.label.localeCompare(b.label));

        if (formattedLanguages.length > 0) {
          setLanguages(formattedLanguages);
        } else {
          setLanguages(FALLBACK_LANGUAGE_OPTIONS);
        }
      } catch (err) {
        console.error("Error fetching languages:", err);
        setLanguages(FALLBACK_LANGUAGE_OPTIONS);
      } finally {
        setLoading(false);
      }
    };

    fetchLanguages();
  }, []);

  const handleLanguageChange = async (option) => {
    try {
      setChangingLanguage(true);
      setError(null);
      const success = await onLanguageChange(option.value);
      if (!success) {
        throw new Error("Failed to update language preference");
      }
    } catch (err) {
      console.error("Error changing language:", err);
      setError("Failed to update language preference");
    } finally {
      setChangingLanguage(false);
    }
  };

  const customOption = ({ innerProps, label, data }) => (
    <div
      {...innerProps}
      className="flex items-center px-4 py-2 cursor-pointer transition-all"
      style={{
        color: "var(--text-primary)",
      }}
      onMouseEnter={(e) =>
        (e.currentTarget.style.background = "var(--contact-hover-bg)")
      }
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      <span className="font-medium" style={{ color: "var(--text-primary)" }}>
        {label}
      </span>
      <span className="ml-2 text-sm" style={{ color: "var(--text-muted)" }}>
        ({data.nativeName})
      </span>
    </div>
  );

  if (loading || changingLanguage) {
    return (
      <div className="flex items-center space-x-2">
        <div
          className="animate-spin rounded-full h-4 w-4 border-b-2"
          style={{
            borderColor: "var(--primary-color)",
          }}
        ></div>
        <span className="text-sm" style={{ color: "var(--text-secondary)" }}>
          {loading ? "Loading languages..." : "Updating language..."}
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="text-sm flex items-center space-x-2"
        style={{ color: "var(--danger-color)" }}
      >
        <span>{error}</span>
        <button
          onClick={() => setError(null)}
          className="transition-colors"
          style={{
            color: "var(--text-primary)",
            ":hover": { color: "var(--text-secondary)" },
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.color = "var(--text-secondary)")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.color = "var(--text-primary)")
          }
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="w-48">
      <Select
        value={
          languages.find((lang) => lang.value === selectedLanguage) ||
          languages.find(
            (lang) =>
              lang.value === normalizeSupportedLanguageCode(selectedLanguage)
          ) ||
          languages.find((lang) => lang.value === "en")
        }
        onChange={handleLanguageChange}
        options={languages}
        className="basic-single"
        classNamePrefix="select"
        isSearchable={true}
        name="language"
        placeholder="Language"
        components={{ Option: customOption }}
        formatOptionLabel={(option) => (
          <div className="flex items-center">
            <span
              className="font-medium"
              style={{ color: "var(--text-primary)" }}
            >
              {option.label}
            </span>
            <span
              className="ml-2 text-sm"
              style={{ color: "var(--text-muted)" }}
            >
              ({option.nativeName})
            </span>
          </div>
        )}
      />
    </div>
  );
};
