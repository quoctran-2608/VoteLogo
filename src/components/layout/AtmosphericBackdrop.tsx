import { useState } from 'react';
import zenBackdropImage from '../../assets/images/zen_mist_backdrop_1797131702689.jpg';

export function AtmosphericBackdrop() {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 pointer-events-none select-none overflow-hidden bg-gradient-to-br from-[#F7F5EE] via-[#F3F5EE] to-[#EFECE1]"
    >
      {!imageFailed && (
        <img
          src={zenBackdropImage}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="w-full h-full object-cover object-center opacity-95 scale-[1.01]"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#FAF8F1]/36 via-[#FBF9F2]/18 to-[#F0F4EC]/30" />
    </div>
  );
}
