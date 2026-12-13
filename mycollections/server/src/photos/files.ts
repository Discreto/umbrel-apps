/** Every file a set of photo rows keeps: the shown one and, for an edited photo, its untouched original. */
export const photoFiles = (rows: { stored_name: string; original_name?: string | null }[]) => rows.flatMap((x) => (x.original_name ? [x.stored_name, x.original_name] : [x.stored_name]));
