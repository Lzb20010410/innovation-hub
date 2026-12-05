import { Alert, Form, Input, InputNumber, Select, Button, Card, message, Row, Col, Upload, Spin, Popconfirm } from 'antd';
import type { UploadFile, UploadProps } from 'antd';
import { RobotOutlined, SendOutlined, SaveOutlined, FileTextOutlined, UploadOutlined, PaperClipOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { innovationAPI, aiAPI, uploadAPI } from '../services/api';
import { requestAIConsent } from '../services/aiConsent';
import type { AttachmentMeta } from '../components/Attachments';
import type { User } from '../App';

const categories = ['流程优化', '技术创新', '产品创意', '管理改善', '降本增效', '安全环保', '数字化转型', '其他'];
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.zip'];
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const defaults = { source_type: 'daily', implementation_status: 'idea' };
const markdownComponents = {
  // Neither preview nor AI output may fetch an external tracking image.
  img: ({ alt }: { alt?: string }) => <span>[图片未加载{alt ? `：${alt}` : ''}]</span>,
};
const errorText = (error: any, fallback: string) => error.response?.data?.error || error.message || fallback;
type SubmissionFile = UploadFile<AttachmentMeta>;

interface Props {
  user: User;
  onProjectChange?: () => void;
}

export default function SubmitPage({ user, onProjectChange }: Props) {
  const [form] = Form.useForm();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const routeKey = id || 'new';
  const [loadedRoute, setLoadedRoute] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [revision, setRevision] = useState<number | null>(null);
  const [originalStatus, setOriginalStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const generation = useRef(0);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [aiMode, setAiMode] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const aiLock = useRef(false);
  const [showPreview, setShowPreview] = useState(false);
  const [fileList, setFileList] = useState<SubmissionFile[]>([]);
  const filesRef = useRef<SubmissionFile[]>([]);
  const [existingFiles, setExistingFiles] = useState<SubmissionFile[]>([]);
  const uploading = useRef(new Set<string>());
  const removing = useRef(new Set<string>());
  const [removingCount, setRemovingCount] = useState(0);
  const dirtyRef = useRef(false);
  const markDirty = () => { dirtyRef.current = true; };

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const setFiles = (files: SubmissionFile[]) => {
    filesRef.current = files;
    setFileList(files);
  };

  useEffect(() => {
    const request = ++generation.current;
    let cancelled = false;
    const active = () => !cancelled && request === generation.current;
    setLoading(!!id);
    setLoadedRoute(null);
    setLoadError('');
    setSaveError('');
    setConflict(false);
    setRevision(null);
    setOriginalStatus('');
    setFiles([]);
    setExistingFiles([]);
    uploading.current.clear();
    removing.current.clear();
    setRemovingCount(0);
    submitLock.current = false;
    aiLock.current = false;
    dirtyRef.current = false;
    setSubmitting(false);
    setAiLoading(false);
    setAiSuggestion('');
    setAiMode('');
    setShowPreview(false);
    form.resetFields();
    form.setFieldsValue(defaults);

    if (!id) {
      setLoadedRoute('new');
    } else if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) {
      setLoadError('无效的投稿编号');
      setLoading(false);
    } else {
      innovationAPI.getDetail(Number(id)).then(res => {
        if (!active()) return;
        const project = res.data;
        if (Number(project.author_id) !== user.id && user.role !== 'admin') {
          throw new Error('只有作者或管理员可以修改此投稿');
        }
        if (!Number.isInteger(project.revision) || project.revision < 0) {
          throw new Error('缺少有效的投稿版本信息，请重新加载后再修改');
        }
        form.setFieldsValue({
          title: project.title || '', summary: project.summary || '', content: project.content || '',
          category: project.category || undefined,
          tags: Array.isArray(project.tags) ? project.tags : (project.tags || '').split(',').map((tag: string) => tag.trim()).filter(Boolean),
          source_type: project.source_type || 'daily',
          competition_year: project.competition_year ?? undefined,
          competition_name: project.competition_name || '', award: project.award || '',
          team_members: project.team_members || '', project_department: project.project_department || '',
          implementation_status: project.implementation_status || 'idea', outcomes: project.outcomes || '',
        });
        const attachments: SubmissionFile[] = (project.attachments || []).map((attachment: AttachmentMeta) => ({
          uid: `existing-${attachment.id}`, name: attachment.original_name, status: 'done',
          size: attachment.size, type: attachment.mime_type, response: attachment,
        }));
        setFiles(attachments);
        setExistingFiles(attachments);
        setRevision(project.revision);
        setOriginalStatus(project.status);
        setLoadedRoute(id);
      }).catch(error => {
        if (active()) setLoadError(errorText(error, '加载投稿失败'));
      }).finally(() => {
        if (active()) setLoading(false);
      });
    }
    // Ignore all late detail/upload/save/AI results after a route change or unmount.
    return () => { cancelled = true; generation.current++; };
  }, [id, reload, user.id, user.role, form]);

  const handleCustomUpload: NonNullable<UploadProps<AttachmentMeta>['customRequest']> = async options => {
    const { file, onSuccess, onError } = options;
    const request = generation.current;
    const uid = (file as File & { uid: string }).uid;
    uploading.current.add(uid);
    const data = new FormData();
    data.append('file', file as File);
    try {
      const res = await uploadAPI.upload(data);
      if (request === generation.current) onSuccess?.(res.data);
    } catch (error: any) {
      if (request === generation.current) {
        message.error(errorText(error, '上传失败'));
        onError?.(error);
      }
    } finally {
      if (request === generation.current) uploading.current.delete(uid);
    }
  };

  const handleBeforeUpload: NonNullable<UploadProps<AttachmentMeta>['beforeUpload']> = (file, batch) => {
    if (submitLock.current || conflict || removing.current.size > 0 || filesRef.current.length + batch.length > 5) {
      message.warning('请等待保存或附件移除结束；附件最多选择 5 个');
      return Upload.LIST_IGNORE;
    }
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) {
      message.error(`不支持的文件类型：${file.name}`);
      return Upload.LIST_IGNORE;
    }
    if (file.size > MAX_FILE_SIZE) {
      message.error(`文件不能超过 10MB：${file.name}`);
      return Upload.LIST_IGNORE;
    }
    return true;
  };

  const handleFileChange: NonNullable<UploadProps<AttachmentMeta>['onChange']> = ({ fileList: files }) => {
    markDirty();
    // Restore server identity if Upload supplies a fresh object for an existing item.
    setFiles(files.map(file => {
      const old = existingFiles.find(item => item.uid === file.uid || item.response?.stored_name === file.response?.stored_name);
      return old ? { ...file, response: old.response } : file;
    }));
  };

  const handleRemoveFile = async (file: SubmissionFile) => {
    if (submitLock.current || conflict || removing.current.size > 0) return false;
    // Upload applies a captured list after async onRemove; serialize list mutations.
    if (uploading.current.size > 0 || filesRef.current.some(item => item.status === 'uploading')) {
      message.warning('请等待所有附件上传结束后再移除');
      return false;
    }
    const old = existingFiles.find(item => item.uid === file.uid || item.response?.stored_name === file.response?.stored_name);
    // Attached files are deselected only; update is the single authoritative mutation.
    if (old) {
      markDirty();
      setFiles(filesRef.current.filter(item => item.uid !== file.uid));
      return true;
    }
    const request = generation.current;
    removing.current.add(file.uid);
    setRemovingCount(removing.current.size);
    try {
      if (file.response?.stored_name) await uploadAPI.remove(file.response.stored_name);
      if (request !== generation.current) return false;
      markDirty();
      setFiles(filesRef.current.filter(item => item.uid !== file.uid));
      return true;
    } catch (error: any) {
      if (request === generation.current) message.error(errorText(error, '移除附件失败，请重试'));
      return false;
    } finally {
      if (request === generation.current) {
        removing.current.delete(file.uid);
        setRemovingCount(removing.current.size);
      }
    }
  };

  const attachmentsBlocked = () => uploading.current.size > 0 || removing.current.size > 0 || filesRef.current.length > 5 || filesRef.current.some(file => file.status !== 'done' || !file.response?.stored_name);
  const handleSubmit = async (status: 'draft' | 'pending' | 'approved') => {
    if (status === 'approved' && (user?.role !== 'admin' || id)) return;
    if (submitLock.current || loading || loadError || loadedRoute !== routeKey || conflict) return;
    if (attachmentsBlocked()) {
      message.warning('请等待附件上传或移除完成；上传失败的附件请移除后重新选择');
      return;
    }
    submitLock.current = true;
    setSubmitting(true);
    setSaveError('');
    const request = generation.current;
    try {
      await form.validateFields(status === 'draft' ? ['title', 'competition_name', 'award', 'team_members', 'project_department', 'outcomes'] : undefined);
      if (request !== generation.current) return;
      if (attachmentsBlocked()) {
        message.warning('附件状态已变化，请等待上传完成或移除失败附件');
        return;
      }
      const values = form.getFieldsValue(true);
      const competition = values.source_type === 'competition';
      const year = competition && values.competition_year != null ? values.competition_year : null;
      if (year !== null && (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1)) {
        message.error(`比赛年份须为 1900–${new Date().getFullYear() + 1} 之间的整数`);
        return;
      }
      const payload = {
        title: values.title.trim(), summary: values.summary || '', content: values.content || '',
        category: values.category || '其他', tags: (values.tags || []).join(','), status,
        attachments: filesRef.current.map(file => file.response!),
        source_type: competition ? 'competition' : 'daily', competition_year: year,
        competition_name: competition ? values.competition_name || '' : '', award: competition ? values.award || '' : '',
        team_members: values.team_members || '', project_department: values.project_department || '',
        implementation_status: values.implementation_status || 'idea', outcomes: values.outcomes || '',
      };
      const res = id
        ? await innovationAPI.update(Number(id), { ...payload, revision })
        : await innovationAPI.create(payload);
      if (request !== generation.current) return;
      if (Number.isInteger(res.data.revision)) setRevision(res.data.revision);
      message.success(res.data.message || (status === 'draft' ? '已保存为草稿' : status === 'approved' ? '已直接入库' : '投稿成功，等待审核！'));
      dirtyRef.current = false;
      onProjectChange?.();
      navigate('/my');
    } catch (error: any) {
      if (request !== generation.current || error.errorFields) return;
      const detail = errorText(error, '保存失败，请重试');
      setSaveError(detail);
      if (error.response?.status === 409) setConflict(true);
      message.error(detail);
    } finally {
      if (request === generation.current) {
        submitLock.current = false;
        setSubmitting(false);
      }
    }
  };

  const handleAiSuggest = async () => {
    if (aiLock.current) return;
    const values = form.getFieldsValue(true);
    if (['title', 'summary', 'content', 'category'].some(field => !values[field]?.trim())) {
      message.warning('请先填写完整的标题、摘要、正文和分类，再获取 AI 建议');
      return;
    }
    const request = generation.current;
    aiLock.current = true;
    setAiLoading(true);
    try {
      const consent = await requestAIConsent('当前填写的标题、摘要、分类和正文');
      if (consent === undefined || request !== generation.current) return;
      setAiSuggestion('');
      setAiMode('');
      const res = await aiAPI.suggest({
        title: values.title || '', summary: values.summary || '', content: values.content || '',
        category: values.category || '', ...consent,
      });
      if (request !== generation.current) return;
      if (res.data.error) throw new Error(res.data.error);
      setAiSuggestion(res.data.suggestion || '未返回建议');
      setAiMode(res.data.mode);
    } catch (error: any) {
      if (request === generation.current) message.error(errorText(error, '获取 AI 建议失败'));
    } finally {
      if (request === generation.current) {
        aiLock.current = false;
        setAiLoading(false);
      }
    }
  };

  const selectedCategory = Form.useWatch('category', form);
  const sourceType = Form.useWatch('source_type', form);
  const content = Form.useWatch('content', form) || '';
  const blocked = fileList.some(file => file.status !== 'done' || !file.response?.stored_name) || removingCount > 0;
  const disabled = submitting || conflict;

  if (loadError) return (
    <div className="page-container">
      <Alert type="error" showIcon message={loadError} description="未加载成功前不会保存任何更改。" />
      <Button onClick={() => setReload(value => value + 1)} style={{ marginTop: 16 }}>重试加载</Button>
    </div>
  );
  if (loading || loadedRoute !== routeKey) return (
    <div className="page-container" role="status" aria-label="正在加载投稿"><Spin /> 正在加载投稿…</div>
  );

  return (
    <div className="page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>{id ? '编辑创新投稿' : '发布创新建议'}</h1>
        <Button icon={<SaveOutlined />} onClick={() => handleSubmit('draft')} loading={submitting} disabled={disabled || blocked}>保存草稿</Button>
      </div>
      {originalStatus === 'approved' && <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="修改已通过的项目需要重新审核" description="保存草稿或提交修改后，项目将暂时从公开成果库移除；重新提交并通过审核后才会恢复展示。" />}
      {originalStatus === 'pending' && <Alert type="info" showIcon style={{ marginBottom: 16 }} message="修改投稿会替换当前待审核版本" description="提交修改后按新版本审核；保存草稿则撤回待审核状态，需再次提交。" />}
      {saveError && <Alert type="error" showIcon style={{ marginBottom: 16 }} message={saveError} description={conflict ? '服务器版本已变化，当前填写内容仍保留。请先复制需要保留的内容，再确认重新加载最新版本；不会自动覆盖。' : '当前填写内容仍保留，可修正后重试。'} />}
      {conflict && (
        <Popconfirm title="重新加载将丢弃当前未保存的修改，是否继续？" onConfirm={() => setReload(value => value + 1)} okText="重新加载" cancelText="保留当前内容">
          <Button style={{ marginBottom: 16 }}>重新加载最新版本</Button>
        </Popconfirm>
      )}
      <div className="submit-layout">
        <div style={{ minWidth: 0 }}>
          <div className="submit-form" style={{ background: 'var(--bg-card)', minWidth: 0 }}>
            <Form form={form} layout="vertical" size="large" initialValues={defaults} disabled={submitting} onValuesChange={markDirty}>
              <Form.Item name="title" label="标题" rules={[{ required: true, whitespace: true, message: '请输入标题' }, { max: 200 }]}>
                <Input placeholder="请输入创新建议标题" maxLength={200} style={{ fontSize: 20, fontWeight: 600 }} />
              </Form.Item>
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="category" label="分类" rules={[{ required: true, message: '请选择分类' }]}>
                    <Select placeholder="选择建议分类">{categories.map(category => <Select.Option key={category} value={category}>{category}</Select.Option>)}</Select>
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="source_type" label="成果来源">
                    <Select options={[{ value: 'daily', label: '日常创新' }, { value: 'competition', label: '历年比赛成果' }]} />
                  </Form.Item>
                </Col>
              </Row>
              {sourceType === 'competition' && (
                <Row gutter={16}>
                  <Col xs={24} sm={8}>
                    <Form.Item name="competition_year" label="比赛年份" rules={[{ required: true, message: '提交比赛成果时请填写年份' }, { type: 'integer', min: 1900, max: new Date().getFullYear() + 1, message: '请输入有效的整数年份' }]}>
                      <InputNumber min={1900} max={new Date().getFullYear() + 1} placeholder="填写实际年份" style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={16}>
                    <Form.Item name="competition_name" label="比赛名称（选填）" rules={[{ max: 100 }]}><Input maxLength={100} placeholder="填写实际比赛名称" /></Form.Item>
                  </Col>
                  <Col span={24}>
                    <Form.Item name="award" label="获奖情况（选填）" rules={[{ max: 100 }]}><Input maxLength={100} placeholder="仅填写已确认的获奖情况，无则留空" /></Form.Item>
                  </Col>
                </Row>
              )}
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="project_department" label="项目部门（选填）" rules={[{ max: 100 }]}><Input maxLength={100} placeholder="填写实际所属部门" /></Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="implementation_status" label="实施阶段">
                    <Select options={[{ value: 'idea', label: '构想' }, { value: 'pilot', label: '试点' }, { value: 'implemented', label: '已实施' }]} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="team_members" label="团队成员（选填）" rules={[{ max: 500 }]}><Input.TextArea rows={2} maxLength={500} showCount placeholder="填写实际参与成员" /></Form.Item>
              <Form.Item name="summary" label="摘要" rules={[{ required: true, whitespace: true, message: '请输入摘要' }, { max: 1000 }]}>
                <Input.TextArea placeholder="简要概括你的创新方案" maxLength={1000} showCount rows={3} />
              </Form.Item>
              <Button type="text" size="small" aria-pressed={showPreview} onClick={() => setShowPreview(value => !value)} style={{ marginBottom: 8, color: 'var(--primary)' }}>{showPreview ? '返回编辑正文' : '预览正文'}</Button>
              <Form.Item name="content" label="详细内容" hidden={showPreview} rules={[{ required: true, whitespace: true, message: '请输入详细内容' }, { max: 50000, message: '正文最多 50000 字' }]}>
                <Input.TextArea placeholder="描述问题、解决方案和预期效益。支持 Markdown；请勿编造数据。" rows={14} maxLength={50000} style={{ fontFamily: "'SF Mono', 'Fira Code', monospace", fontSize: 14 }} />
              </Form.Item>
              {showPreview && (
                <Card size="small" title="正文预览" style={{ marginBottom: 16, minHeight: 300, background: 'var(--bg-card)', borderRadius: 'var(--radius-md)' }}>
                  <div className="detail-content" style={{ padding: 12, boxShadow: 'none', border: 'none', overflowWrap: 'anywhere' }}><ReactMarkdown skipHtml components={markdownComponents}>{content || '*暂无内容*'}</ReactMarkdown></div>
                </Card>
              )}
              <Form.Item name="outcomes" label="实际成果与成效（选填）" rules={[{ max: 5000 }]}>
                <Input.TextArea rows={4} maxLength={5000} showCount placeholder="仅填写有依据的实际成果、数据或应用情况，尚无成果可留空" />
              </Form.Item>
              <Form.Item name="tags" label="标签（选填）">
                <Select mode="tags" placeholder="添加标签，最多 5 个" tokenSeparators={[',']} maxCount={5}>
                  {['AI', '自动化', '流程优化', '降本增效', '数字化', '物联网', '大数据', '绿色环保'].map(tag => <Select.Option key={tag} value={tag}>{tag}</Select.Option>)}
                </Select>
              </Form.Item>
              <Form.Item label={<span><PaperClipOutlined /> 附件（选填）</span>}>
                <Upload fileList={fileList} multiple maxCount={5} customRequest={handleCustomUpload} beforeUpload={handleBeforeUpload} onChange={handleFileChange} onRemove={handleRemoveFile} disabled={disabled || removingCount > 0}>
                  <Button icon={<UploadOutlined />} disabled={disabled || removingCount > 0 || fileList.length >= 5}>添加附件</Button>
                </Upload>
                <div className="submit-upload-tip">单个 ≤10MB，最多 5 个。新文件选择后立即上传；已有附件的移除只在保存成功后生效。上传失败请移除后重新选择。</div>
                {existingFiles.filter(old => !fileList.some(file => file.response?.id === old.response?.id)).map(old => (
                  <Button key={old.uid} type="link" disabled={disabled || removingCount > 0 || fileList.length >= 5} onClick={() => {
                    if (submitLock.current || conflict || removing.current.size > 0 || filesRef.current.length >= 5 || filesRef.current.some(file => file.uid === old.uid)) return;
                    markDirty();
                    setFiles([...filesRef.current, old]);
                  }} style={{ height: 'auto', whiteSpace: 'normal', textAlign: 'left' }}>恢复附件：{old.name}</Button>
                ))}
              </Form.Item>
              {blocked && <Alert type="warning" showIcon message="附件尚未就绪，暂不能保存或提交" style={{ marginBottom: 16 }} />}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, paddingTop: 8 }}>
                {user?.role === 'admin' && !id && (
                  <Popconfirm title="直接入库将不经审核立即公开展示，确认内容完整准确？" okText="直接入库" cancelText="再检查一下" onConfirm={() => handleSubmit('approved')}>
                    <Button loading={submitting} disabled={disabled || blocked} style={{ borderRadius: 'var(--radius-sm)', minHeight: 42 }}>直接入库</Button>
                  </Popconfirm>
                )}
                <Button type="primary" icon={<SendOutlined />} onClick={() => handleSubmit('pending')} loading={submitting} disabled={disabled || blocked} style={{ borderRadius: 'var(--radius-sm)', fontWeight: 600, minHeight: 42 }}>提交审核</Button>
              </div>
            </Form>
          </div>
        </div>
        <div className="submit-sidebar" style={{ minWidth: 0 }}>
          <div className="ai-card">
            <div className="ai-card-header"><RobotOutlined /> AI 写作建议</div>
            <div className="ai-card-content" style={{ maxHeight: 320, overflow: 'auto', overflowWrap: 'anywhere' }}>
              {aiSuggestion ? <><p>{aiMode === 'local' ? '本地模板建议（未调用外部 AI）' : aiMode === 'real' ? '外部 AI 生成建议' : '建议来源未标明，请核实'}</p><ReactMarkdown skipHtml components={markdownComponents}>{aiSuggestion}</ReactMarkdown></> : <p>按需获取结构与表达建议。是否允许向外部 AI 发送当前内容，由你在请求前确认；建议中的事实与数据请自行核实。</p>}
            </div>
            <Button block onClick={handleAiSuggest} loading={aiLoading} disabled={submitting} style={{ marginTop: 12, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', color: 'var(--primary)' }}>获取 AI 建议</Button>
          </div>
          <div className="submit-info-card">
            <h4><FileTextOutlined style={{ marginRight: 6 }} /> 提交信息</h4>
            <div className="submit-info-row"><span className="submit-info-label">正文字数</span><span className="submit-info-value">{content.length} / 50000</span></div>
            <div className="submit-info-row"><span className="submit-info-label">分类</span><span className="submit-info-value">{selectedCategory || '未选择'}</span></div>
            <div className="submit-info-row"><span className="submit-info-label">审核流程</span><span className="submit-info-value">提交后待审核</span></div>
            <p style={{ color: 'var(--text-secondary)', marginTop: 16 }}>草稿只需填写标题。正式提交需填写分类、摘要和正文；比赛成果还需填写年份。</p>
          </div>
        </div>
      </div>
    </div>
  );
}
