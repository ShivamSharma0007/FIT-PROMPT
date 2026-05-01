import { useState } from "react";
import axios from "axios";
import { Button } from "./ui/button";
import { generateWorkoutPrompt } from "../lib/prompt";
import AIIcon from "../assets/ai-icon.svg";
import { useNavigate } from "react-router-dom";

export const WorkoutGenerator = ({ user }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const generateWorkout = async () => {
    console.log("first step");
    setLoading(true);
    setError("");

    const API_BACKEND_URL = import.meta.env.VITE_APP_BACKEND_URL;
    const OPENROUTER_API_KEY = import.meta.env.VITE_APP_OPENROUTER_API_KEY;

    try {
      const prompt = generateWorkoutPrompt(user);

      // --- OpenRouter streaming call ---
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "inclusionai/ling-2.6-1t:free",
          messages: [
            {
              role: "system",
              content: "You are a professional fitness trainer. Always return only valid JSON with no markdown fences.",
            },
            {
              role: "user",
              content: prompt,
            },
          ],
          stream: true,
        }),
      });

      if (!response.ok) {
        throw new Error(`OpenRouter error: ${response.statusText}`);
      }

      // --- Collect streamed chunks ---
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let rawMessage = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });

        // SSE lines look like: "data: {...}" or "data: [DONE]"
        const lines = chunk.split("\n").filter((l) => l.startsWith("data: "));
        for (const line of lines) {
          const jsonStr = line.replace("data: ", "").trim();
          if (jsonStr === "[DONE]") continue;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) rawMessage += content;
          } catch {
            // partial chunk — safe to ignore
          }
        }
      }

      console.log("raw content:", rawMessage);

      // --- Parse JSON (strip fences if model adds them anyway) ---
      const match = rawMessage.match(/```(?:json)?\s*([\s\S]*?)```/);
      let workoutData;
      if (match?.[1]) {
        workoutData = JSON.parse(match[1]);
      } else {
        workoutData = JSON.parse(rawMessage);
      }

      console.log("✅ Parsed JSON:", workoutData);

      // --- Save to backend ---
      const saveResponse = await fetch(`${API_BACKEND_URL}/api/user/workout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify(workoutData),
      });

      if (!saveResponse.ok) {
        throw new Error("Failed to save workout plan");
      }

      navigate("/dashboard");
    } catch (err) {
      console.error(err);
      setError(err.message || "Failed to generate workout plan");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="workout-generator">
      <Button
        onClick={generateWorkout}
        disabled={loading}
        className="generate-button rounded-full bg-orange-400"
      >
        <img src={AIIcon} alt="ai-icon" />
        {loading ? "Generating..." : "Generate Workout Plan"}
      </Button>
      {error && <p className="error">{error}</p>}
    </div>
  );
};