import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export interface HistoryExplantion {
  subject: string;
  title: string;
  content: string;
  videoDescription: string;
  imagePrompt: string;
  additionalInfo: string;
}

export interface QuizItem {
  question: string;
  answer: boolean;
  explanation: string;
}

export interface QuizResult {
  score: number;
  total: number;
  wrongAnswers: Array<{
    question: string;
    explanation: string;
  }>;
  feedback: {
    weakness: string;
    advice: string;
  };
}

export const analyzeHistoryQuestion = async (
  subject: string,
  questionText?: string,
  imageData?: { data: string; mimeType: string }
): Promise<HistoryExplantion> => {
  const parts: any[] = [
    { text: `당신은 역사 교사입니다. 다음 역사 질문을 분석하여 상세한 해설을 제공하세요.
    과목: ${subject}
    질문/상황: ${questionText || "이미지의 역사적 상황을 분석해주세요."}
    
    모든 답변은 한국어로 작성하며, 지정된 JSON 형식으로만 응답하세요.` }
  ];

  if (imageData && imageData.data) {
    parts.push({
      inlineData: {
        data: imageData.data,
        mimeType: imageData.mimeType
      }
    });
  }

  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: { parts },
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          subject: { type: Type.STRING },
          title: { type: Type.STRING },
          content: { type: Type.STRING, description: "상세 역사 해설 (마크다운 사용 가능)" },
          videoDescription: { type: Type.STRING, description: "다큐멘터리 내레이션 스타일의 짧은 대사" },
          imagePrompt: { type: Type.STRING, description: "이 장면을 AI 이미지로 생성하기 위한 영어 프롬프트" },
          additionalInfo: { type: Type.STRING, description: "추가 역사 상식" },
        },
        required: ["subject", "title", "content", "videoDescription", "imagePrompt", "additionalInfo"]
      }
    }
  });

  return JSON.parse(response.text);
};

export const generateOXQuiz = async (explanation: HistoryExplantion): Promise<QuizItem[]> => {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `다음 역사적 내용을 바탕으로 도전적인 OX 퀴즈 3문제를 생성하세요: "${explanation.content}"
    학습자가 깊이 있게 이해했는지 확인할 수 있는 내용이어야 합니다. 반드시 JSON 배열 형식으로 응답하세요.`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            answer: { type: Type.BOOLEAN },
            explanation: { type: Type.STRING }
          },
          required: ["question", "answer", "explanation"]
        }
      }
    }
  });

  return JSON.parse(response.text);
};

export const generateFeedback = async (
  subject: string,
  quizItems: QuizItem[],
  userResponses: boolean[]
): Promise<QuizResult> => {
  const results = quizItems.map((item, index) => ({
    question: item.question,
    isCorrect: item.answer === userResponses[index],
    explanation: item.explanation
  }));

  const score = results.filter(r => r.isCorrect).length;

  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `과목: ${subject}, 퀴즈 결과: ${JSON.stringify(results)}. 
    사용자의 약점을 분석하고 따뜻한 격려와 학습 조언을 제공하세요. 반드시 JSON 형식으로 응답하세요.`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          weakness: { type: Type.STRING },
          advice: { type: Type.STRING }
        },
        required: ["weakness", "advice"]
      }
    }
  });

  const feedback = JSON.parse(response.text);

  return {
    score,
    total: quizItems.length,
    wrongAnswers: results.filter(r => !r.isCorrect).map(r => ({
      question: r.question,
      explanation: r.explanation
    })),
    feedback
  };
};

export const generateHistoricalImage = async (prompt: string): Promise<string> => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-image",
      contents: {
        parts: [
          { text: `Historically accurate cinematic illustration: ${prompt}. Highly detailed, masterpiece, historical art style.` }
        ]
      },
      config: {
        imageConfig: {
          aspectRatio: "16:9"
        }
      }
    });

    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData) {
        return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
      }
    }
    throw new Error("No image data in response");
  } catch (error) {
    console.error("Image generation failed, falling back to placeholder:", error);
    const keywords = encodeURIComponent(prompt.split(',')[0] || "history");
    return `https://images.unsplash.com/photo-1599839575945-a9e5af0c3fa5?auto=format&fit=crop&q=80&w=1200&history=${keywords}`;
  }
};
