import { z } from "zod";

export const HandleSchema = z
  .string()
  .trim()
  .min(1, "Handle is required")
  .max(64, "Handle must be at most 64 characters")
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/,
    "Handle may only contain letters, numbers, dots, underscores, or hyphens",
  );

export const GenerateWrappedRequestSchema = z.object({
  mode: z.enum(["individual", "organization"]),
  organizationHandle: HandleSchema.optional(),
  // Accepted only to explicitly reject cross-user lookup attempts (403 Forbidden)
  requestedUsername: HandleSchema.optional(),
  forceRefresh: z.boolean().optional().default(false),
  syncGallery: z.boolean().optional().default(true),
  timeZone: z
    .string()
    .trim()
    .max(64)
    .regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$|^UTC$/, "Invalid time zone")
    .optional(),
});

export const ShareCardFormatSchema = z.enum(["portrait", "story", "square"]);

export const DeleteShareCardRequestSchema = z.object({
  mode: z.enum(["individual", "organization"]),
  organizationHandle: HandleSchema.optional(),
});

const line = (max: number) => z.string().trim().min(4).max(max);
/** The model writes the voice lines only (see personalizer.ts). */
export const AiNarrativeOutputSchema = z.object({
  archetypeTitle: line(60),
  openingHook: line(260),
  playfulNote: line(240),
  closingMotto: line(260),
});

export const TokenSignInRequestSchema = z.object({
  token: z
    .string()
    .trim()
    .min(8, "Please provide a valid Hugging Face token")
    .max(256)
    .refine(
      (val) => val.startsWith("hf_"),
      "Hugging Face access tokens begin with hf_",
    ),
});
