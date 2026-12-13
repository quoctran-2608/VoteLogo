import { useState } from 'react';
import zenLandscapeImage from '../../assets/images/zen_nature_landscape_1797138123624.jpg';

export function AtmosphericBackdrop() {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 pointer-events-none select-none overflow-hidden bg-gradient-to-br from-[#F7F5EE] via-[#F2F4EE] to-[#ECEAE0]"
    >
      {!imageFailed && (
        <img
          src={zenLandscapeImage}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="w-full h-full object-cover object-center opacity-90 scale-[1.02] saturate-[0.92]"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#FAF8F2]/56 via-[#F7F5EE]/38 to-[#EEF2EA]/52" />
    </div>
  );
}
