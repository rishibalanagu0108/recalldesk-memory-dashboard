import logging
import os
from typing import List

from app.utils.prompts import MEMORY_CATEGORIZATION_PROMPT
from dotenv import load_dotenv
from openai import OpenAI
from pydantic import BaseModel
from tenacity import retry, stop_after_attempt, wait_exponential

load_dotenv()


class MemoryCategories(BaseModel):
    categories: List[str]


@retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=4, max=15))
def get_categories_for_memory(memory: str) -> List[str]:
    try:
        if os.getenv("LLM_PROVIDER", "").lower() == "gemini":
            from google import genai
            from google.genai import types

            with genai.Client(api_key=os.getenv("GOOGLE_API_KEY")) as client:
                response = client.models.generate_content(
                    model=os.getenv("LLM_MODEL", "gemini-3.5-flash-lite"),
                    contents=memory,
                    config=types.GenerateContentConfig(
                        system_instruction=MEMORY_CATEGORIZATION_PROMPT,
                        response_mime_type="application/json",
                        response_schema=MemoryCategories,
                        temperature=0,
                    ),
                )
            parsed = MemoryCategories.model_validate_json(response.text)
            return [cat.strip().lower() for cat in parsed.categories]

        messages = [
            {"role": "system", "content": MEMORY_CATEGORIZATION_PROMPT},
            {"role": "user", "content": memory}
        ]

        # Let OpenAI handle the pydantic parsing directly
        completion = OpenAI().beta.chat.completions.parse(
            model="gpt-4o-mini",
            messages=messages,
            response_format=MemoryCategories,
            temperature=0
        )

        parsed: MemoryCategories = completion.choices[0].message.parsed
        return [cat.strip().lower() for cat in parsed.categories]

    except Exception as e:
        logging.error(f"[ERROR] Failed to get categories: {e}")
        raise
