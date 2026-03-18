import { cmsFetch } from "./client";

type Locale = "es" | "en" | "ca";

export type ContactSubmissionInput = {
  name: string;
  email: string;
  phone?: string;
  subject?: string;
  message: string;
  locale: Locale;
  sourcePage?: string;
  consentAccepted: boolean;
  honeypot?: string;
};

export type ContactSubmissionResult = {
  success: boolean;
  submissionId?: string;
};

export const saveContactSubmission = async (
  input: ContactSubmissionInput,
): Promise<ContactSubmissionResult> => {
  return cmsFetch<ContactSubmissionResult>("/contact-submissions", {
    method: "POST",
    body: JSON.stringify(input),
  });
};
