import { z } from 'zod';

import { emailSchema } from './common';

export const newsletterSubscribeSchema = z.object({
  email: emailSchema,
  consent: z.boolean().refine((value) => value, 'Persetujuan wajib dicentang'),
  website: z.string().max(200).default(''),
  source: z.string().trim().max(60).default('landing_footer'),
});

export type NewsletterSubscribeInput = z.infer<typeof newsletterSubscribeSchema>;
