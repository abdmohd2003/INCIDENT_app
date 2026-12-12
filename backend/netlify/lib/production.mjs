export function productionOnly(context) {
  const deployment = context?.deploy?.context;
  if (
    context?.deploy?.published === false ||
    (deployment && deployment !== "production") ||
    (!deployment && process.env.SITE_ID)
  )
    throw new Error(
      "Private product functions are disabled outside production.",
    );
}
