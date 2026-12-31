import hero from "../../assets/kotaku/hero.jpeg";
import Button from "../Common/Button";

function Hero() {
  return (
    <section
      id="home"
      className="relative min-h-[640px] overflow-hidden bg-[#251b2d] pt-[76px] sm:min-h-[700px]"
    >
      <img
        src={hero}
        alt="Kedai KotaKu Wonosobo"
        className="absolute inset-0 h-full w-full object-cover object-center opacity-45"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#251b2d]/95 via-[#251b2d]/75 to-[#251b2d]/25" />
      <div className="absolute inset-x-0 bottom-0 h-1 bg-[#e7007d]" />
      <div className="relative mx-auto flex min-h-[564px] max-w-7xl items-center px-5 py-14 sm:min-h-[624px] sm:px-6 sm:py-20">
        <div className="max-w-2xl text-white">
          <p className="inline-flex rounded-full bg-white px-3 py-2 text-[10px] font-black tracking-[.14em] text-[#e7007d] sm:px-4 sm:text-xs">
            KEDAI KOTAKU · WONOSOBO
          </p>
          <h1 className="mt-5 text-4xl font-black leading-[.95] tracking-tight sm:mt-6 sm:text-7xl">
            Makanan lezat.
            <br />
            <span className="text-[#f9d423]">Tempat nyaman.</span>
          </h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-white/90 sm:mt-7 sm:text-lg sm:leading-8">
            Dari mie jebew, nasi goreng, sampai minuman segar—semuanya siap
            menemani waktu santaimu.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:mt-10 sm:flex-row">
            <a href="#menu" className="w-full sm:w-auto">
              <Button>Lihat menu</Button>
            </a>
            <a href="#contact" className="w-full sm:w-auto">
              <Button variant="secondary">Lokasi kedai</Button>
            </a>
          </div>
          <div className="mt-10 flex gap-6 border-t border-white/30 pt-5 text-xs text-white/90 sm:mt-12 sm:gap-8 sm:pt-6 sm:text-sm">
            <span>
              <b className="block text-lg text-white sm:text-xl">08.00–20.00</b>
              Buka setiap hari
            </span>
            <span>
              <b className="block text-lg text-white sm:text-xl">
                Jl. Argopeni 30
              </b>
              Wonosobo
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
export default Hero;
