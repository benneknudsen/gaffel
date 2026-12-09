type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function Page({ params }: PageProps) {
  await params; // id bruges først når opskriftsskærmen bygges i #4.
  return <main id="main" data-screen="opskrift" />;
}
