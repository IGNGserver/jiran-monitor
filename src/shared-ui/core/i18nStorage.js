const labels = {
  'management.section.storage': ['Data management', '数据管理', '資料管理', 'データ管理', '데이터 관리'],
  'storage.database': ['Hub database', '中枢数据库', '中樞資料庫', 'ハブのデータベース', '허브 데이터베이스'],
  'storage.total': ['Total size', '总占用', '總用量', '合計サイズ', '전체 크기'],
  'storage.raw': ['Usage events', '用量明细', '用量明細', '使用量の明細', '사용량 상세'],
  'storage.rollups': ['Summaries', '历史汇总', '歷史彙總', '履歴の集計', '기록 집계'],
  'storage.kept': [
    'The Hub keeps daily and lifetime totals, including tokens, costs and credits.',
    '每天的统计和累计总数会永久保留，包括 Token、费用和积分。',
    '每日統計與累計總數會永久保留，包含 Token、費用與點數。',
    'トークン、費用、クレジットの日別集計と累計は無期限に保持されます。',
    '토큰, 비용, 크레딧의 일별 집계와 누적 합계는 영구 보관합니다.'
  ],
  'storage.policy': ['Retention policy', '明细保留策略', '明細保留原則', '保持ポリシー', '보관 정책'],
  'storage.full': ['Keep all details', '完整记录 · 永不裁剪', '完整記錄 · 永不裁剪', 'すべての明細を保持', '모든 상세 기록 보관'],
  'storage.balanced': [
    'Balanced · 30 days of details, 180 days of hourly data',
    '均衡 · 明细 30 天，小时汇总 180 天',
    '均衡 · 明細 30 天，每小時彙總 180 天',
    '標準 · 明細 30 日、時間別集計 180 日',
    '균형 · 상세 30일, 시간별 집계 180일'
  ],
  'storage.compact': [
    'Save space · 7 days of details, 30 days of hourly data',
    '节省空间 · 明细 7 天，小时汇总 30 天',
    '節省空間 · 明細 7 天，每小時彙總 30 天',
    '容量優先 · 明細 7 日、時間別集計 30 日',
    '공간 절약 · 상세 7일, 시간별 집계 30일'
  ],
  'storage.custom': ['Custom', '自定义', '自訂', 'カスタム', '사용자 지정'],
  'storage.rawDays': ['Days to keep details', '原始明细保留天数', '原始明細保留天數', '明細の保持日数', '상세 기록 보관 일수'],
  'storage.hourlyDays': ['Days to keep hourly data (0 for unlimited)', '小时汇总保留天数（0 为永久）', '每小時彙總保留天數（0 為永久）', '時間別集計の保持日数（0 で無期限）', '시간별 집계 보관 일수 (0은 무제한)'],
  'storage.unsaved': [
    'Unsaved changes. The Hub continues to use the saved policy.',
    '更改尚未保存，中枢仍按原策略运行。',
    '變更尚未儲存，中樞仍依原則執行。',
    '変更は未保存です。保存済みの設定が引き続き適用されます。',
    '저장하지 않은 변경 사항이 있습니다. 허브는 저장된 정책을 계속 사용합니다.'
  ],
  'storage.deleted': ['Include deleted devices', '包含已删除设备的明细', '包含已刪除裝置的明細', '削除済みのデバイスを含める', '삭제한 기기도 포함'],
  'storage.invalid': [
    'Enter 1–3650 whole days. Keep hourly data at least as long as details, or enter 0 for unlimited.',
    '请输入 1 到 3650 的整数。小时汇总的保留天数不能少于明细，填 0 可永久保留。',
    '請輸入 1 到 3650 的整數。每小時彙總的保留天數不得少於明細，填 0 可永久保留。',
    '1～3650 の整数を入力してください。時間別集計は明細以上の日数、または無期限の 0 を指定します。',
    '1~3650 사이의 정수를 입력하세요. 시간별 집계 기간은 상세 기록 기간 이상으로 설정하거나 무제한인 0을 입력하세요.'
  ],
  'storage.schedule': [
    'After saving, the Hub summarizes older records daily at 03:00 UTC.',
    '保存后，中枢每天在 UTC 03:00 自动汇总超出保留期的记录。',
    '儲存後，中樞每天在 UTC 03:00 自動彙總超過保留期限的記錄。',
    '保存すると毎日 03:00 UTC に保持期間を過ぎた記録を集計します。',
    '저장하면 허브에서 매일 03:00 UTC에 보관 기간이 지난 기록을 집계합니다.'
  ],
  'storage.warning': [
    'Back up the database and check historical costs first. Summarizing permanently removes individual prices and timestamps. Older queries lose time precision.',
    '请先备份数据库并核对历史费用。汇总后会永久移除逐笔单价和时间戳，历史查询的时间精度也会降低。',
    '請先備份資料庫並核對歷史費用。彙總後會永久移除逐筆單價和時間戳記，歷史查詢的時間精度也會降低。',
    '先にデータベースをバックアップし、過去の費用を確認してください。集計後は個別の単価と時刻が失われ、履歴の時間精度が下がります。',
    '먼저 데이터베이스를 백업하고 이전 비용을 확인하세요. 집계 후에는 개별 단가와 시각을 복구할 수 없고 조회 시간 단위가 커집니다.'
  ],
  'storage.confirmSchedule': ['Save this policy and enable daily pruning?', '保存此策略并启用每日自动裁剪？', '儲存此原則並啟用每日自動裁剪？', 'この設定を保存し、毎日の自動整理を有効にしますか？', '이 정책을 저장하고 매일 자동으로 정리할까요?'],
  'storage.confirmRun': ['Apply the saved retention policy now?', '立即按已保存的策略裁剪历史明细？', '立即依儲存的原則裁剪歷史明細？', '保存した設定で履歴を今すぐ整理しますか？', '저장된 정책에 따라 지금 정리할까요?'],
  'storage.loading': ['Loading…', '正在读取…', '讀取中…', '読み込み中…', '불러오는 중…'],
  'storage.preview': ['Preview pruning', '预览裁剪结果', '預覽裁剪結果', '整理をプレビュー', '정리 미리보기'],
  'storage.estimate': ['Sample-based estimates', '按样本估算', '依樣本估算', 'サンプルに基づく推計', '표본 기반 추정치'],
  'storage.rawRows': ['Details to summarize', '待汇总明细条数', '待彙總明細筆數', '集計対象の明細数', '집계할 상세 건수'],
  'storage.hourlyRows': ['Hourly rows to combine', '待合并小时记录数', '待合併每小時記錄數', '日別にまとめる時間別行数', '일별로 합산할 시간별 행 수'],
  'storage.estimatedBytes': ['Affected detail size', '涉及的明细体积', '涉及的明細大小', '対象明細のサイズ', '대상 상세 크기'],
  'storage.estimateHint': [
    'The estimate covers raw details. MySQL can reuse space internally before the file size on disk changes.',
    '仅估算涉及的原始明细体积。MySQL 可复用表内空间，磁盘文件可能不会立即变小。',
    '僅估算涉及的原始明細大小。MySQL 可重複使用資料表內空間，磁碟檔案可能不會立即縮小。',
    'サイズは対象明細の推計です。MySQL は領域を再利用するため、ディスク上のファイルがすぐに縮小しない場合があります。',
    '대상 상세 기록 크기의 추정치입니다. MySQL은 테이블 내부 공간을 재사용하므로 디스크 파일이 즉시 줄지 않을 수 있습니다.'
  ],
  'storage.saveFirst': ['Save the policy and preview again to run it now.', '若要立即裁剪，请先保存策略，再重新预览。', '若要立即裁剪，請先儲存原則再重新預覽。', '今すぐ実行するには設定を保存して再度プレビューしてください。', '지금 실행하려면 정책을 저장하고 다시 미리 보세요.'],
  'storage.run': ['Prune now', '立即裁剪', '立即裁剪', '今すぐ整理', '지금 정리'],
  'storage.started': ['Pruning started', '已开始裁剪', '已開始裁剪', '整理を開始しました', '정리를 시작했습니다'],
  'storage.never': ['Never', '尚未执行', '尚未執行', '未実行', '실행 기록 없음'],
  'storage.lastRun': ['Last run {time} · Processed {count}', '上次执行 {time} · 已处理 {count} 条', '上次執行 {time} · 已處理 {count} 筆', '前回の実行 {time} · 処理済み {count} 件', '마지막 실행 {time} · {count}건 처리'],
  'storage.running': ['Pruning… {count} processed', '正在裁剪，已处理 {count} 条', '正在裁剪，已處理 {count} 筆', '整理中… {count} 件処理済み', '정리 중… {count}건 처리'],
  'storage.failed': ['Request failed. Refresh and try again.', '请求失败，请刷新后重试。', '請求失敗，請重新整理後再試。', 'リクエストに失敗しました。更新して再試行してください。', '요청에 실패했습니다. 새로고침 후 다시 시도하세요.'],
  'storage.stale': ['Refresh and generate a new preview before running.', '请刷新并重新预览后再执行。', '請重新整理並再次預覽後再執行。', '更新して再度プレビューしてから実行してください。', '새로고침하고 다시 미리 본 후 실행하세요.'],
  'storage.jobFailed': ['Pruning failed. Check the Hub logs before retrying.', '裁剪失败，请查看中枢日志后重试。', '裁剪失敗，請查看中樞記錄後再試。', '整理に失敗しました。ハブのログを確認してから再試行してください。', '정리에 실패했습니다. 허브 로그를 확인한 후 다시 시도하세요.'],
  'storage.diagnostics': ['Writes today (UTC, since Hub start)', '今日写入诊断（UTC，仅本次中枢运行）', '今日寫入診斷（UTC，僅本次中樞執行）', '本日の書き込み（UTC、ハブ起動後）', '오늘 기록 진단 (UTC, 허브 시작 이후)'],
  'storage.byDevice': ['New events by device', '各设备新增明细', '各裝置新增明細', 'デバイス別の新規明細', '기기별 새 상세 기록'],
  'storage.written': ['New events', '新增明细', '新增明細', '新規明細', '새 상세 기록'],
  'storage.filteredZero': ['Empty events skipped', '已过滤全零明细', '已過濾全零明細', '除外した全ゼロ明細', '제외한 전체 0 기록'],
  'storage.precisionNoise': ['Rounding noise', '精度误差', '精度誤差', '丸め誤差', '반올림 오차'],
  'storage.costOnly': ['Cost without tokens', '无 Token 费用记录', '無 Token 費用記錄', 'トークンなしの費用記録', '토큰 없는 비용 기록']
};

export const STORAGE_MESSAGES = Object.fromEntries(['en', 'zh-CN', 'zh-TW', 'ja', 'ko'].map((locale, index) =>
  [locale, Object.fromEntries(Object.entries(labels).map(([key, values]) => [key, values[index]]))]));
