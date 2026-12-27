// Bộ định tuyến Trợ Lý Giọng Nói Tiếng Việt Toàn App cho CarHub VF5 (v2 — Rảnh tay 100%)
// Phân tích tự nhiên câu nói từ nút Mic:
// - Dẫn đường Nhà / Cơ quan / Trạm sạc V-Green / Bãi đỗ xe / Cây xăng / Cà phê / TTTM / Địa điểm bất kỳ
// - Điều khiển phát rảnh tay: Tạm dừng / Phát tiếp / Bài tiếp / Bài trước / Auto-Mix / Ngẫu nhiên / Yêu thích
// - Chuyển chế độ Nhạc ↔ Video 4K, Phóng to / Thu nhỏ cỡ chữ, Mở QR / EQ / Pin VF5 / HUD / Phim / TV-VOV / Báo Audio / Sáng-Tối.

import type { FootballSourceId, RailSection } from '../types';

export type VoicePoiMode = 'parking' | 'cafe' | 'mall' | 'gas';
export type VoiceMediaAction = 'pause' | 'play' | 'next' | 'prev' | 'mix' | 'shuffle' | 'favorite';
export type VoiceToolsTab = 'qr' | 'ev' | 'eq' | 'hazards' | 'safety';

export type VoiceCommandIntent =
  | { type: 'navigate_home' }
  | { type: 'navigate_work' }
  | { type: 'find_ev' }
  | { type: 'find_poi'; mode: VoicePoiMode; label: string }
  | { type: 'navigate_place'; query: string }
  | { type: 'media_control'; action: VoiceMediaAction }
  | { type: 'switch_screen'; screen: RailSection }
  | { type: 'set_view_mode'; mode: 'classic' | 'ytmusic' }
  | { type: 'adjust_scale'; dir: 'up' | 'down' }
  | { type: 'open_tools'; tab: VoiceToolsTab }
  | { type: 'search_movie'; query: string }
  | { type: 'open_football'; query?: string; source?: 'all' | FootballSourceId }
  | { type: 'open_tv'; channelQuery?: string }
  | { type: 'open_news'; topic?: string }
  | { type: 'set_theme'; theme: 'light' | 'dark' }
  | { type: 'open_hud' }
  | { type: 'search_music'; query: string };

export function stripVietnameseTones(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
}

function normalizeVi(raw: string): string {
  return stripVietnameseTones(raw).replace(/[.!?,;:]+$/g, '').trim();
}

export function parseVietnameseVoiceCommand(rawInput: string): VoiceCommandIntent {
  const raw = rawInput.trim();
  const norm = normalizeVi(raw);
  if (!norm) return { type: 'search_music', query: raw };

  // 1) Điều khiển phát rảnh tay (Tạm dừng / Phát tiếp / Qua bài / Bài trước / Đài Auto-Mix / Ngẫu nhiên / Thả tim)
  if (
    /^(tam dung|dung nhac|dung phat|tat nhac|ngung nhac|dung lai|pause|stop|dung video)$/.test(norm)
  ) {
    return { type: 'media_control', action: 'pause' };
  }
  if (/^(phat tiep|tiep tuc|tiep tuc phat|mo tiep|bat tiep|resume|play)$/.test(norm)) {
    return { type: 'media_control', action: 'play' };
  }
  if (
    /^(bai tiep|bai tiep theo|bai ke tiep|bai sau|qua bai|chuyen bai|next|bo qua bai nay)$/.test(
      norm
    )
  ) {
    return { type: 'media_control', action: 'next' };
  }
  if (/^(bai truoc|lui bai|quay lai bai truoc|bai cu|previous)$/.test(norm)) {
    return { type: 'media_control', action: 'prev' };
  }
  if (/^(bat |mo )?(dai tu dong|auto ?mix|phat tu dong|radio mix)$/.test(norm)) {
    return { type: 'media_control', action: 'mix' };
  }
  if (/^(bat |mo )?(phat ngau nhien|tron bai|ngau nhien|shuffle)$/.test(norm)) {
    return { type: 'media_control', action: 'shuffle' };
  }
  if (/^(luu yeu thich|them vao yeu thich|tha tim|yeu thich bai nay)$/.test(norm)) {
    return { type: 'media_control', action: 'favorite' };
  }

  // 2) Phóng to / Thu nhỏ giao diện chữ & nút cho màn VF5 8"
  if (/^(phong to|phong to chu|tang co chu|chu to|chu to hon|to hon|zoom in)$/.test(norm)) {
    return { type: 'adjust_scale', dir: 'up' };
  }
  if (/^(thu nho|thu nho chu|giam co chu|chu nho|chu nho hon|nho lai|zoom out)$/.test(norm)) {
    return { type: 'adjust_scale', dir: 'down' };
  }

  // 3) Chuyển đổi Nhạc nền ↔ Xem hình Video 4K
  if (
    /^(chuyen sang video|xem video|bat video|mo hinh video|xem hinh|che do video|xem mv)$/.test(
      norm
    )
  ) {
    return { type: 'set_view_mode', mode: 'classic' };
  }
  if (
    /^(chi nghe nhac|tat hinh|tat video|che do nhac|chuyen sang nhac|nghe nhac nen)$/.test(norm)
  ) {
    return { type: 'set_view_mode', mode: 'ytmusic' };
  }

  // 4) Mở công cụ VF5 (Mã QR điện thoại / Equalizer DSP / Pin EV / Điểm cảnh báo)
  if (/^(mo |bat |hien )?(ma qr|quet qr|ket noi dien thoai|dieu khien tu xa|co-?pilot)$/.test(norm)) {
    return { type: 'open_tools', tab: 'qr' };
  }
  if (/^(mo |bat |chinh )?(am thanh|equalizer|eq|chinh bass|loa vf5|dsp)$/.test(norm)) {
    return { type: 'open_tools', tab: 'eq' };
  }
  if (/^(kiem tra pin|pin xe|dung luong pin|quang duong pin|pin vf5)$/.test(norm)) {
    return { type: 'open_tools', tab: 'ev' };
  }

  // 5) Chuyển màn hình nhanh (Về Bản đồ Cockpit / Khám phá / Yêu thích / Lịch sử)
  if (
    /^(ve |mo |quay ve |chuyen sang )?(ban do|man hinh chinh|man hinh lai|cockpit|trang chu)$/.test(
      norm
    )
  ) {
    return { type: 'switch_screen', screen: 'cockpit' };
  }
  if (/^(mo |vao |xem )(kham pha|kho nhac|danh muc nhac)$/.test(norm)) {
    return { type: 'switch_screen', screen: 'browse' };
  }
  if (/^(mo |vao |xem )(danh sach yeu thich|nhac yeu thich|playlist)$/.test(norm)) {
    return { type: 'switch_screen', screen: 'favorites' };
  }
  if (/^(mo |vao |xem )(lich su|lich su nghe|bai vua nghe)$/.test(norm)) {
    return { type: 'switch_screen', screen: 'history' };
  }

  // 6) Dẫn đường về nhà / cơ quan
  if (/^(dan duong |chi duong |di |lai xe )?(ve nha|toi nha|den nha|nha rieng)$/.test(norm)) {
    return { type: 'navigate_home' };
  }
  if (
    /^(dan duong |chi duong |di |lai xe )?(di lam|den co quan|toi co quan|van phong|cong ty)$/.test(
      norm
    )
  ) {
    return { type: 'navigate_work' };
  }

  // 7) Tìm trạm sạc VinFast / V-Green & các điểm POI thiết yếu quanh xe (Bãi đỗ xe / Cây xăng / Cà phê / TTTM)
  if (/(tram sac|sac pin|sac xe|v-?green|vinfast sac|tru sac)/.test(norm)) {
    return { type: 'find_ev' };
  }
  if (
    /^(tim |dan duong |chi duong |di toi )?(bai do xe|cho do xe|cho gui xe|bai gui xe)( gan nhat| gan day| quanh day)?$/.test(
      norm
    )
  ) {
    return { type: 'find_poi', mode: 'parking', label: 'Bãi đỗ xe gần nhất' };
  }
  if (
    /^(tim |dan duong |chi duong |di toi )?(cay xang|tram xang|do xang|petrolimex)( gan nhat| gan day| quanh day)?$/.test(
      norm
    )
  ) {
    return { type: 'find_poi', mode: 'gas', label: 'Cây xăng gần nhất' };
  }
  if (
    /^(tim |dan duong |chi duong |di toi )?(quan ca phe|ca phe|coffee|highlands)( gan nhat| gan day| quanh day)$/.test(
      norm
    ) ||
    /^(tim quan ca phe|tim ca phe)$/.test(norm)
  ) {
    return { type: 'find_poi', mode: 'cafe', label: 'Quán cà phê gần nhất' };
  }
  if (
    /^(tim |dan duong |chi duong |di toi )?(trung tam thuong mai|vincom|aeon mall|sieu thi)( gan nhat| gan day| quanh day)$/.test(
      norm
    )
  ) {
    return { type: 'find_poi', mode: 'mall', label: 'Trung tâm thương mại gần nhất' };
  }

  // 8) Dẫn đường tới địa điểm bất kỳ
  const navMatch = raw.match(
    /^(?:dẫn đường|dan duong|chỉ đường|chi duong|đi tới|di toi|đi đến|di den|tìm đường|tim duong|tìm địa điểm|tim dia diem)\s+(?:đến|den|tới|toi|ra|vào|vao|về|ve)?\s*(.+)$/i
  );
  if (navMatch && navMatch[1]?.trim().length >= 2) {
    return { type: 'navigate_place', query: navMatch[1].trim() };
  }

  // 9) Mở / Tìm phim trong Rạp Phim 4 nguồn
  const movieMatch = raw.match(
    /^(?:mở phim|mo phim|xem phim|tìm phim|tim phim|chiếu phim|chieu phim|rạp phim|rap phim)\s*(.*)$/i
  );
  if (movieMatch) {
    return { type: 'search_movie', query: (movieMatch[1] || '').trim() };
  }

  // 9.5) Mở / Tìm trận Bóng Đá Trực Tiếp (Cola TV / Xôi Chè / Gà Vàng / Xôi Lạc / Sút Bóng / SportXZ / Quốc tế FAST)
  if (
    /^(mo |bat |xem |truc tiep |lich )?(bong da|da bong|ga vang|xoi lac|xoi che|cola tv|sut ?bong|sport ?xz|kenh fast|the thao quoc te|quoc te fast)/.test(
      norm
    ) ||
    /^(xem tran|mo tran|tim tran)\s+/.test(norm)
  ) {
    let source: 'all' | FootballSourceId = 'all';
    if (/\b(kenh fast|quoc te fast|the thao quoc te|fast)\b/.test(norm)) source = 'fast';
    else if (/\bsport ?xz\b/.test(norm)) source = 'sportxz';
    else if (/\bsut ?bong\b/.test(norm)) source = 'sutbong';
    else if (norm.includes('ga vang')) source = 'gavang';
    else if (norm.includes('xoi lac')) source = 'xoilac';
    else if (norm.includes('xoi che')) source = 'xoiche';
    else if (norm.includes('cola')) source = 'cola';

    const cleanedTeam = raw
      .replace(
        /^(?:(?:mở|mo|bật|bat|xem|tìm|tim|trực tiếp|truc tiep|lịch|lich)\s+)?(?:trực tiếp\s+|truc tiep\s+)?(?:bóng đá|bong da|đá bóng|da bong|trận đấu|tran dau|trận|tran|gà vàng|ga vang|xôi lạc|xoi lac|xôi chè|xoi che|cola tv|cola|sút bóng tv|sut bong tv|sutbong tv|sút bóng|sut bong|sutbong|sportxz|sport xz|kênh fast|kenh fast|quốc tế fast|quoc te fast|thể thao quốc tế|the thao quoc te)\s*/i,
        ''
      )
      .replace(/^(?:hôm nay|hom nay|trực tiếp|truc tiep|live|ngay|luôn|luon)\s*$/i, '')
      .trim();

    return {
      type: 'open_football',
      source,
      query: cleanedTeam || undefined,
    };
  }

  // 10) Mở TV Live / Radio VOV Giao thông / VTV / HTV
  if (
    /^(mo |bat |xem |nghe )?(vov|vov giao thong|vtv\d*|htv\d*|tv live|truyen hinh|tivi|radio)/.test(
      norm
    )
  ) {
    const chMatch = norm.match(/(vov giao thong|vov\d*|vtv\d*|htv\d*)/);
    return { type: 'open_tv', channelQuery: chMatch?.[1] || '' };
  }

  // 11) Đọc Báo / Tin tức / Báo Audio
  if (/^(doc bao|nghe bao|bao audio|tin tuc|tin moi|mo bao|bat bao|diem tin)/.test(norm)) {
    return { type: 'open_news' };
  }

  // 12) Bật HUD kính lái
  if (/^(bat |mo )?(hud|kinh lai|dong ho kinh lai)/.test(norm)) {
    return { type: 'open_hud' };
  }

  // 13) Đổi giao diện Sáng / Tối
  if (/^(che do toi|giao dien toi|nen toi|bat che do toi|ban dem)/.test(norm)) {
    return { type: 'set_theme', theme: 'dark' };
  }
  if (/^(che do sang|giao dien sang|nen sang|bat che do sang|ban ngay)/.test(norm)) {
    return { type: 'set_theme', theme: 'light' };
  }

  // 14) Mặc định: tìm nhạc YouTube (cắt gọn từ đệm đầu câu)
  const cleanMusic = raw
    .replace(
      /^(?:mở nhạc|mo nhac|nghe nhạc|nghe nhac|bật bài|bat bai|mở bài|mo bai|phát bài|phat bai|tìm bài|tim bai|mở youtube|mo youtube)\s+/i,
      ''
    )
    .trim();
  return { type: 'search_music', query: cleanMusic || raw };
}

export const VOICE_COMMAND_HINTS = [
  { icon: '⚡', label: 'Trạm sạc gần nhất', cmd: 'Tìm trạm sạc VinFast' },
  { icon: '🅿️', label: 'Tìm bãi đỗ xe', cmd: 'Tìm bãi đỗ xe gần nhất' },
  { icon: '🏠', label: 'Dẫn đường về nhà', cmd: 'Dẫn đường về nhà' },
  { icon: '⏭️', label: 'Qua bài tiếp theo', cmd: 'Bài tiếp theo' },
  { icon: '📻', label: 'Bật VOV Giao thông', cmd: 'Bật VOV Giao thông' },
  { icon: '📰', label: 'Đọc tin mới hôm nay', cmd: 'Đọc báo tin mới' },
  { icon: '🎬', label: 'Mở phim hành động', cmd: 'Mở phim hành động' },
  { icon: '⚽', label: 'Xem bóng đá trực tiếp', cmd: 'Mở bóng đá trực tiếp' },
  { icon: '🔍', label: 'Phóng to cỡ chữ', cmd: 'Phóng to chữ' },
];
