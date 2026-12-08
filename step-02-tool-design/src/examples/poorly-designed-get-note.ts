import { z } from "zod";

export const poorlyDesignedGetNoteExample = {
  name: "thing",
  description: "",
  inputSchema: z.object({
    id: z.string().optional(),
  }),
};
