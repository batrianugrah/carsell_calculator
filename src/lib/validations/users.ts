import { z } from 'zod';

const roleSchema = z.enum(['OWNER', 'APPRAISER', 'ADMIN_OPS', 'SALES'], {
  errorMap: () => ({ message: 'Role tidak valid.' }),
});

export const passwordSchema = z
  .string()
  .min(8, 'Kata sandi minimal 8 karakter.')
  .max(72, 'Kata sandi maksimal 72 karakter.');

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid.'),
  full_name: z.string().trim().min(2, 'Nama minimal 2 karakter.').max(120),
  phone: z.string().trim().max(30).optional().nullable(),
  role: roleSchema,
  password: passwordSchema,
});

export const updateUserSchema = z
  .object({
    role: roleSchema.optional(),
    is_active: z.boolean().optional(),
    password: passwordSchema.optional(),
  })
  .refine(
    (v) => v.role !== undefined || v.is_active !== undefined || v.password !== undefined,
    { message: 'Tidak ada perubahan yang dikirim.' }
  );

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
