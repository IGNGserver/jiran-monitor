// Each row carries en, zh-CN, zh-TW, ja and ko in that order.
const labels = {
  'nav.accounts': ['Accounts', '账户', '帳戶', 'アカウント', '계정'],
  'page.accounts.description': ['Manage credentials, quota and model checks.', '管理凭据、额度与模型指纹探测。', '管理憑證、額度與模型指紋探測。', '認証情報、利用枠、モデルの照合を管理します。', '인증 정보, 사용 한도 및 모델 지문 검사를 관리합니다.'],
  'accounts.quota': ['Quota probe', '额度探测', '額度探測', '利用枠の確認', '한도 검사'],
  'accounts.fingerprint': ['Fingerprint probe', '指纹探测', '指紋探測', 'モデル指紋の照合', '모델 지문 검사'],
  'accounts.subscription': ['Subscription', '订阅', '訂閱', 'サブスクリプション', '구독'],
  'accounts.off': ['Off', '已关闭', '已關閉', 'オフ', '꺼짐'],
  'accounts.alerts': ['Open fingerprint alerts', '待确认指纹告警', '待確認指紋警示', '未確認の指紋アラート', '미확인 지문 알림'],
  'accounts.ack': ['Acknowledge', '确认', '確認', '確認済みにする', '확인'],
  'accounts.mismatch': ['Model mismatch', '模型不匹配', '模型不符', 'モデルの不一致', '모델 불일치'],
  'accounts.warning': ['A provider reported a different model. Open Accounts to review the result.', '服务商返回的模型与预期不符。请前往账户查看探测结果。', '服務商回報的模型與預期不符。請前往帳戶查看探測結果。', '報告されたモデルが想定と異なります。アカウントで結果を確認してください。', '서비스에서 보고한 모델이 예상과 다릅니다. 계정에서 검사 결과를 확인하세요.'],
  'accounts.configure': ['Configure', '配置', '設定', '設定', '설정'],
  'accounts.back': ['Back to accounts', '返回账户列表', '返回帳戶清單', 'アカウント一覧に戻る', '계정 목록으로 돌아가기'],
  'accounts.channels': ['New API / OpenAI-compatible / Anthropic-compatible / Custom', 'New API / OpenAI 兼容 / Anthropic 兼容 / 自定义上游', 'New API / OpenAI 相容 / Anthropic 相容 / 自訂上游', 'New API / OpenAI 互換 / Anthropic 互換 / カスタム', 'New API / OpenAI 호환 / Anthropic 호환 / 사용자 지정'],
  'accounts.custom': ['Custom upstream', '自定义上游', '自訂上游', 'カスタム接続先', '사용자 지정 서버'],
  'accounts.refreshQuota': ['Check quota now', '立即探测额度', '立即探測額度', '利用枠を今すぐ確認', '지금 한도 검사'],
  'accounts.run': ['Check fingerprints now', '立即探测指纹', '立即探測指紋', '今すぐ指紋を照合', '지금 지문 검사'],
  'accounts.override': ['Override API base URL (optional)', '覆盖 API 基础地址（可选）', '覆寫 API 基礎網址（選填）', 'API ベース URL の上書き（任意）', 'API 기본 URL 재정의(선택)'],
  'accounts.models': ['Target models', '目标模型', '目標模型', '対象モデル', '대상 모델'],
  'accounts.expected': ['Expected model (optional)', '预期模型（可选）', '預期模型（選填）', '想定モデル（任意）', '예상 모델(선택)'],
  'accounts.aliases': ['Accepted aliases (optional, comma separated)', '接受的别名（可选，逗号分隔）', '接受的別名（選填，以逗號分隔）', '許可する別名（任意、カンマ区切り）', '허용할 별칭(선택, 쉼표로 구분)'],
  'accounts.addModel': ['Add model', '添加模型', '新增模型', 'モデルを追加', '모델 추가'],
  'accounts.modelLimit': ['Add 1–10 distinct models before saving. Each accepts up to 32 aliases.', '请先添加 1–10 个不同的模型，每个模型最多接受 32 个别名。', '請先新增 1–10 個不同的模型，每個模型最多接受 32 個別名。', '異なるモデルを 1～10 個追加してください。別名は各 32 個までです。', '서로 다른 모델을 1~10개 추가하세요. 모델당 별칭은 최대 32개입니다.'],
  'accounts.auto': ['Automatic checks', '自动探测', '自動探測', '自動照合', '자동 검사'],
  'accounts.interval': ['Interval', '按频率', '按頻率', '間隔', '주기'],
  'accounts.daily': ['Daily at a fixed time', '定时定点', '每日定時', '毎日指定時刻', '매일 정해진 시간'],
  'accounts.time': ['Time', '时间', '時間', '時刻', '시간'],
  'accounts.zone': ['Time zone', '时区', '時區', 'タイムゾーン', '시간대'],
  'accounts.cost': ['Save changes before running. Scheduled checks use quota and may incur charges.', '请先保存再手动探测。自动探测会消耗额度，可能产生费用。', '請先儲存再手動探測。自動探測會消耗額度，可能產生費用。', '実行前に保存してください。自動照合は利用枠を消費し、課金される場合があります。', '실행 전에 저장하세요. 자동 검사는 한도를 소모하며 요금이 발생할 수 있습니다.'],
  'accounts.confirmRun': ['Run a fingerprint check for {name}? Each model receives a request that may incur charges.\n{models}', '为账户「{name}」立即探测指纹？每个模型将收到一次请求，可能产生费用。\n{models}', '立即為帳戶「{name}」探測指紋？每個模型會收到一次請求，可能產生費用。\n{models}', '「{name}」の指紋を照合しますか？各モデルに 1 回リクエストし、課金される場合があります。\n{models}', '{name} 계정의 지문을 검사할까요? 모델별로 한 번씩 요청하며 요금이 발생할 수 있습니다.\n{models}'],
  'accounts.risk': [
    'The Hub makes infrequent requests using your subscription credentials and official client interfaces. This may consume quota, incur charges or trigger account restrictions. Check your provider’s terms. Enable probes and accept these risks?',
    'Hub 会使用订阅凭据，通过官方客户端接口低频探测。这可能消耗额度、产生费用或触发账户限制。请核对服务商条款。是否接受上述风险并启用探测？',
    'Hub 會使用訂閱憑證，透過官方用戶端介面低頻探測。這可能消耗額度、產生費用或觸發帳戶限制。請確認服務商條款。是否接受上述風險並啟用探測？',
    'Hub は契約の認証情報と公式クライアントのインターフェイスを使い、低頻度で確認します。利用枠の消費、課金、アカウント制限の可能性があります。利用規約を確認し、リスクに同意して有効にしますか？',
    'Hub는 구독 인증 정보와 공식 클라이언트 인터페이스를 사용하여 낮은 빈도로 검사합니다. 한도 소모, 과금 또는 계정 제한이 발생할 수 있습니다. 서비스 약관을 확인하고 위험에 동의하여 검사를 켤까요?'
  ],
  'accounts.usage': ['{ms} ms · tokens in {input} / out {output}', '{ms} 毫秒 · 输入 {input} / 输出 {output} token', '{ms} 毫秒 · 輸入 {input} / 輸出 {output} token', '{ms} ミリ秒 · 入力 {input} / 出力 {output} トークン', '{ms}밀리초 · 입력 {input} / 출력 {output} 토큰'],
  'accounts.nativeHint': ['Save each field first. Submit the credential last to apply changes.', '请逐项保存，最后提交凭据以应用更改。', '請逐項儲存，最後提交憑證以套用變更。', '各項目を保存し、最後に認証情報を送信して適用します。', '각 항목을 저장한 후 마지막으로 인증 정보를 제출하여 적용하세요.']
};

export const ACCOUNT_MESSAGES = Object.fromEntries(['en', 'zh-CN', 'zh-TW', 'ja', 'ko'].map((locale, index) =>
  [locale, Object.fromEntries(Object.entries(labels).map(([key, values]) => [key, values[index]]))]));
