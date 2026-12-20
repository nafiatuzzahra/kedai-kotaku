function About() {
  return (
    <section id="about" className="bg-white py-24">
      <div className="mx-auto grid max-w-7xl gap-10 px-6 md:grid-cols-2 md:items-center">
        <div>
          <p className="text-sm font-black tracking-[0.2em] text-[#8136be]">
            TENTANG KAMI
          </p>
          <h2 className="mt-3 text-4xl font-black text-[#073d2b]">
            Teman nyantai setiap saat
          </h2>
        </div>
        <div className="rounded-3xl border border-purple-100 bg-gradient-to-br from-[#fff6cf] via-[#fff1f8] to-[#e8fbf8] p-7 text-lg leading-8 text-stone-600 shadow-sm">
          Kedai KotaKu hadir sebagai tempat santai untuk menikmati mie pedas,
          camilan, nasi, dan minuman favorit. Kami percaya hidangan sederhana
          yang dibuat dengan sepenuh hati selalu terasa istimewa.
        </div>
      </div>
    </section>
  );
}
export default About;
