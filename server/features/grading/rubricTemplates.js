// Official scoring rubric of the Social Responder contest (đề V5 dùng chung).
// Each track has 8 criteria T1–T8 scored 0–10 in 0.5 steps with equal weights:
// Điểm Track = (T1 + … + T8) / 8.

// Shared score bands ("Mô tả mức điểm dùng chung"). Half steps belong to the lower band
// (e.g. 3.5 is still "Cơ bản") so every 0.5 step from 0 to 10 falls in exactly one band.
const SCORE_BANDS = [
  {
    label: 'Xuất sắc',
    minScore: 10,
    maxScore: 10,
    description: 'Xuất sắc trong phạm vi lõi: kết quả mạnh hơn baseline, test ẩn/edge case tốt, giải thích và tái lập đầy đủ. Không bắt buộc API social thật, tự train LLM hoặc realtime production.',
  },
  {
    label: 'Rất tốt',
    minScore: 8,
    maxScore: 9.5,
    description: 'Hoàn chỉnh trong phạm vi track, kết quả đáng tin cậy trên tập ẩn, xử lý tốt ca khó và đo được chất lượng; có bảo vệ trước lỗi đặc thù. Tính năng ngoài phạm vi không thay thế chất lượng lõi.',
  },
  {
    label: 'Tốt',
    minScore: 6,
    maxScore: 7.5,
    description: 'Hoàn thành phần lớn 4 mô-đun bắt buộc, chạy được trên input mới, có metric/log và xử lý ít nhất một ca khó; không yêu cầu hạ tầng vượt đề.',
  },
  {
    label: 'Đạt một phần',
    minScore: 4,
    maxScore: 5.5,
    description: 'Chức năng chính đã chạy với các case cơ bản; còn nhiều giới hạn; chất lượng chưa ổn định hoặc chưa xử lý tốt edge case; có thể demo nhưng chưa đủ tin cậy để sử dụng thực tế.',
  },
  {
    label: 'Cơ bản',
    minScore: 0.5,
    maxScore: 3.5,
    description: 'Có ý tưởng hoặc prototype rất đơn giản nhưng xử lý thiếu nhiều trường hợp; kết quả sai hoặc thiếu đáng kể; phụ thuộc thao tác thủ công; chưa chứng minh được độ ổn định.',
  },
  {
    label: 'Không có / không chạy',
    minScore: 0,
    maxScore: 0,
    description: 'Không triển khai tiêu chí, không có bằng chứng demo, hoặc chức năng không hoạt động trên bộ dữ liệu đã cấp.',
  },
];

const CRITERION_WEIGHT = 12.5; // 8 equal criteria = 100%

const TRACK_RUBRICS = {
  1: {
    title: 'Track 1 – Social Intelligence',
    criteria: [
      ['T1', 'Tiền xử lý dữ liệu social', 'Đánh giá khả năng xử lý emoji, teencode, viết tắt, không dấu, sai chính tả, từ lóng, kéo dài ký tự và noise mà vẫn giữ được ý nghĩa.'],
      ['T2', 'Spam / Irrelevant Detection', 'Đánh giá khả năng phát hiện spam/nội dung không liên quan trên bình luận thô; ưu tiên F1 (kèm Precision/Recall) thay vì chỉ Accuracy khi dữ liệu mất cân bằng.'],
      ['T3', 'Topic Classification', 'Đánh giá phân loại topic về phim, lịch phát, gói xem, thanh toán và khiếu nại; ưu tiên Macro F1.'],
      ['T4', 'Sentiment Analysis', 'Đánh giá positive/neutral/negative và khả năng xử lý ngôn ngữ social nhiễu.'],
      ['T5', 'Priority / Urgency Detection', 'Đánh giá khả năng xác định mức ưu tiên dựa trên nội dung, topic và sentiment.'],
      ['T6', 'Confidence / Explainability', 'Đánh giá confidence có ý nghĩa, calibration hợp lý hoặc giải thích được vì sao hệ thống đưa ra nhãn.'],
      ['T7', 'Batch / Realtime Pipeline & Integration', 'Đánh giá pipeline nhận message → xử lý → structured event trên batch mới/stream giả lập; có chỉ số độ trễ và xử lý lỗi. Không yêu cầu service realtime production.'],
      ['T8', 'Demo, UI/API, Architecture & Documentation', 'Đánh giá khả năng demo end-to-end, API/dashboard, kiến trúc, chất lượng code và tài liệu.'],
    ],
  },
  2: {
    title: 'Track 2 – AI Response Engine',
    criteria: [
      ['T1', 'Retrieval Quality', 'Đánh giá tìm đúng đoạn Knowledge/QA/Lịch phát, xét source_id và hiệu lực valid_from/valid_to.'],
      ['T2', 'Answer Correctness', 'Đánh giá câu trả lời có đúng nội dung nghiệp vụ và trả lời đúng câu hỏi hay không.'],
      ['T3', 'Grounding / Hallucination Control', 'Đánh giá câu trả lời dựa trên nguồn có thật; không bịa lịch phát, quyền lợi gói hoặc chính sách.'],
      ['T4', 'Conversation Context Understanding', 'Đánh giá hiểu ít nhất một chuỗi 2–3 lượt, câu hỏi nối tiếp và phân biệt lúc ngữ cảnh chưa đủ; không yêu cầu xây NLP của Track 1.'],
      ['T5', 'Response Quality & Brand Compliance', 'Đánh giá tone, độ rõ ràng, độ ngắn gọn và tuân thủ brand/policy.'],
      ['T6', 'Citation / Evidence / Confidence', 'Đánh giá khả năng trả source/citation phù hợp và confidence/handoff có ý nghĩa.'],
      ['T7', 'Performance & RAG Pipeline', 'Đánh giá pipeline retrieval → generate → guardrail trên input mới; có báo cáo latency và lỗi, không yêu cầu vector DB hoặc LLM tự huấn luyện.'],
      ['T8', 'Demo, UI/API, Architecture & Documentation', 'Đánh giá demo end-to-end, khả năng quan sát nguồn được dùng, API/dashboard, kiến trúc, code và tài liệu.'],
    ],
  },
  3: {
    title: 'Track 3 – Smart Engagement Automation',
    criteria: [
      ['T1', 'Decision / Routing Quality', 'Đánh giá AUTO_REPLY / HUMAN_REVIEW / IGNORE / ESCALATE theo Automation_Policy hiện hành.'],
      ['T2', 'Auto-pilot Workflow', 'Đánh giá publish qua simulator chỉ khi được phép, không yêu cầu kết nối social API thật.'],
      ['T3', 'Co-pilot / Human-in-the-loop', 'Đánh giá Review Queue với Approve/Reject và kết quả chuyển trạng thái. Edit & Approve hoặc thao tác Escalate nâng cao là minh chứng tăng chất lượng, không phải điều kiện bắt buộc.'],
      ['T4', 'Risk / Priority Assessment', 'Đánh giá xác định risk/priority và lý do routing.'],
      ['T5', 'Event Processing / Realtime Simulator', 'Đánh giá xử lý batch/stream giả lập, trạng thái hàng đợi và độ trễ; không yêu cầu realtime service liên tục hay message broker phân tán.'],
      ['T6', 'Reliability / Retry / Idempotency', 'Đánh giá duplicate/idempotency, một ca HTTP 429/502/timeout và retry có kiểm soát; không yêu cầu scheduler đa node.'],
      ['T7', 'Audit Log / Observability', 'Đánh giá lưu tối thiểu quyết định, reviewer (nếu có), trạng thái, attempt, timestamp; truy vết một message_id end-to-end.'],
      ['T8', 'Demo, UI/API, Architecture & Documentation', 'Đánh giá dashboard review, simulator đa nền tảng, kiến trúc, code, tài liệu và demo end-to-end.'],
    ],
  },
};

// Header of a score-band column: "Rất tốt (8 - 9.5)". The import parser reads the label and range back from it.
function bandHeader(band) {
  return `${band.label} (${band.minScore} - ${band.maxScore})`;
}

const DESCRIPTION_HEADER = 'Mô tả tiêu chí';

// True for the optional criterion-description column (any column from D on).
function isDescriptionHeader(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return normalized === 'mô tả' || normalized === 'mô tả tiêu chí';
}

/** Rows (header first) of the criteria sheet for one track. */
function buildTrackTemplateRows(trackNo) {
  const track = TRACK_RUBRICS[trackNo];
  if (!track) return null;
  const header = ['Mã', 'Tiêu chí', 'Trọng số', DESCRIPTION_HEADER, ...SCORE_BANDS.map(bandHeader)];
  const rows = track.criteria.map(([code, name, description]) => [
    code,
    name,
    `${CRITERION_WEIGHT}%`,
    description,
    ...SCORE_BANDS.map((band) => band.description),
  ]);
  return [header, ...rows];
}

module.exports = {
  SCORE_BANDS,
  CRITERION_WEIGHT,
  TRACK_RUBRICS,
  DESCRIPTION_HEADER,
  bandHeader,
  isDescriptionHeader,
  buildTrackTemplateRows,
};
