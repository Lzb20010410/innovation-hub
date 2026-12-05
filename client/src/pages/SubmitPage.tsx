import { Form, Input, Select, Button, Card, message, Tag, Switch, Row, Col, Upload } from 'antd';
import { RobotOutlined, SendOutlined, SaveOutlined, FileTextOutlined, CheckCircleOutlined, UploadOutlined, PaperClipOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { innovationAPI, aiAPI, uploadAPI } from '../services/api';
import type { User } from '../App';

const categories = ['流程优化', '技术创新', '产品创意', '管理改善', '降本增效', '安全环保', '数字化转型', '其他'];

const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.zip'];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

interface Props {
  user: User;
}

export default function SubmitPage({ user }: Props) {
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [previewContent, setPreviewContent] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [charCount, setCharCount] = useState(0);
  const [fileList, setFileList] = useState<any[]>([]);

  // 选文件即上传到 /api/uploads，返回的元数据在提交时随表单一并关联
  const handleCustomUpload = async (options: any) => {
    const { file, onSuccess, onError } = options;
    const fd = new FormData();
    fd.append('file', file as File);
    try {
      const res = await uploadAPI.upload(fd);
      onSuccess(res.data, file);
    } catch (err: any) {
      message.error(err.response?.data?.error || '上传失败');
      onError(err);
    }
  };

  const handleBeforeUpload = (file: File) => {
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

  // 提交前移除附件：同时删掉服务器上的孤儿文件
  const handleRemoveFile = async (file: any) => {
    const stored = file.response?.stored_name;
    if (stored) {
      try { await uploadAPI.remove(stored); } catch { /* 忽略 */ }
    }
  };

  const handleSubmit = async (status: string) => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      const attachments = fileList.filter(f => f.status === 'done' && f.response).map(f => f.response);
      await innovationAPI.create({ ...values, tags: values.tags?.join(','), status, attachments });
      message.success(status === 'draft' ? '已保存为草稿' : '投稿成功，等待审核！');
      navigate(status === 'draft' ? '/my' : '/');
    } catch (err: any) {
      if (err.response) message.error(err.response.data?.error || '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAiSuggest = async () => {
    const values = form.getFieldsValue();
    if (!values.title && !values.summary && !values.content) {
      message.warning('请先填写一些内容再获取AI建议');
      return;
    }
    setAiLoading(true);
    try {
      const res = await aiAPI.suggest({
        title: values.title || '', summary: values.summary || '',
        content: values.content || '', category: values.category || '',
      });
      setAiSuggestion(res.data.suggestion);
    } catch { message.error('获取AI建议失败'); }
    finally { setAiLoading(false); }
  };

  const selectedCategory = Form.useWatch('category', form);

  return (
    <div className="page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
          发布创新建议
        </h1>
        <Button icon={<SaveOutlined />} onClick={() => handleSubmit('draft')} loading={submitting}>
          保存草稿
        </Button>
      </div>

      <div className="submit-layout">
        {/* 左侧编辑区 */}
        <div>
          <div className="submit-form">
            <Form form={form} layout="vertical" size="large">
              <Form.Item name="title" rules={[{ required: true, message: '请输入标题' }]}>
                <Input
                  placeholder="请输入创新建议标题（5-100字）"
                  maxLength={100}
                  variant="borderless"
                  style={{ fontSize: 20, fontWeight: 600, padding: '8px 0' }}
                />
              </Form.Item>

              <Row gutter={16}>
                <Col span={16}>
                  <Form.Item name="category" rules={[{ required: true, message: '请选择分类' }]}>
                    <Select placeholder="选择建议分类">
                      {categories.map(c => <Select.Option key={c} value={c}>{c}</Select.Option>)}
                    </Select>
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="priority" initialValue="medium">
                    <Select>
                      <Select.Option value="high">高优先级</Select.Option>
                      <Select.Option value="medium">中优先级</Select.Option>
                      <Select.Option value="low">低优先级</Select.Option>
                    </Select>
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item name="summary" rules={[{ required: true, message: '请输入摘要' }]}>
                <Input.TextArea
                  placeholder="简要概括你的创新方案..."
                  maxLength={200}
                  showCount
                  rows={3}
                  style={{ borderRadius: 8 }}
                />
              </Form.Item>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>详细内容</span>
                <Button
                  type="text"
                  size="small"
                  onClick={() => {
                    setPreviewContent(form.getFieldValue('content') || '');
                    setShowPreview(!showPreview);
                  }}
                  style={{ color: 'var(--primary)', fontWeight: 500 }}
                >
                  {showPreview ? '编辑' : '预览'}
                </Button>
              </div>

              {showPreview ? (
                <Card size="small" style={{ marginBottom: 16, minHeight: 300, background: 'var(--bg-page)', borderRadius: 'var(--radius-md)' }}>
                  <div className="detail-content" style={{ padding: 12, boxShadow: 'none', border: 'none' }}>
                    <ReactMarkdown>{previewContent || '*暂无内容*'}</ReactMarkdown>
                  </div>
                </Card>
              ) : (
                <Form.Item name="content" rules={[{ required: true, message: '请输入详细内容' }]}>
                  <Input.TextArea
                    placeholder={'## 问题描述\n\n描述当前面临的问题...\n\n## 解决方案\n\n详细的方案描述...\n\n## 预期效益\n\n预期的收益和效果...'}
                    rows={14}
                    style={{ fontFamily: "'SF Mono', 'Fira Code', monospace", fontSize: 14, borderRadius: 8 }}
                    onChange={e => setCharCount(e.target.value.length)}
                  />
                </Form.Item>
              )}

              <Form.Item name="tags">
                <Select mode="tags" placeholder="添加标签" tokenSeparators={[',']} maxCount={5}>
                  {['AI', '自动化', '流程优化', '降本增效', '数字化', '物联网', '大数据', '绿色环保'].map(t => (
                    <Select.Option key={t} value={t}>{t}</Select.Option>
                  ))}
                </Select>
              </Form.Item>

              <div style={{ marginBottom: 8 }}>
                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                  <PaperClipOutlined style={{ marginRight: 6 }} />附件
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-tertiary)', marginLeft: 8 }}>
                  支持图片 / PDF / Office / 压缩包，单个 ≤10MB，最多 5 个
                </span>
              </div>
              <div style={{ marginBottom: 20 }}>
                <Upload
                  fileList={fileList}
                  multiple
                  maxCount={5}
                  listType="picture"
                  customRequest={handleCustomUpload}
                  beforeUpload={handleBeforeUpload}
                  onChange={({ fileList: fl }) => setFileList(fl)}
                  onRemove={handleRemoveFile}
                >
                  <Button icon={<UploadOutlined />} style={{ borderRadius: 8 }}>添加附件</Button>
                </Upload>
                <div className="submit-upload-tip">选择后立即上传；图片可在详情页在线预览，PDF 可在线查看，其余提供下载。</div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 8 }}>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  onClick={() => handleSubmit('pending')}
                  loading={submitting}
                  style={{ borderRadius: 8, fontWeight: 600, height: 42, paddingInline: 28 }}
                >
                  提交建议
                </Button>
              </div>
            </Form>
          </div>
        </div>

        {/* 右侧信息栏 */}
        <div className="submit-sidebar">
          {/* AI 建议 */}
          <div className="ai-card">
            <div className="ai-card-header">
              <RobotOutlined /> AI 写作建议
              <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 400, color: 'var(--text-tertiary)' }}>已启用</span>
            </div>
            {aiSuggestion ? (
              <div className="ai-card-content" style={{ maxHeight: 200, overflow: 'auto' }}>
                <ReactMarkdown>{aiSuggestion}</ReactMarkdown>
              </div>
            ) : (
              <div className="ai-card-content">
                <p>建议补充具体的数据依据，会增加方案的说服力。</p>
                <p style={{ marginTop: 8 }}>可参考类似建议「基于 AI 的审批流程优化」的结构。</p>
              </div>
            )}
            <Button
              block
              onClick={handleAiSuggest}
              loading={aiLoading}
              style={{ marginTop: 12, borderRadius: 8, border: '1px solid var(--border)', color: 'var(--primary)', fontWeight: 500 }}
            >
              获取 AI 建议
            </Button>
          </div>

          {/* 提交信息 */}
          <div className="submit-info-card">
            <h4><FileTextOutlined style={{ marginRight: 6 }} /> 提交信息</h4>
            <div className="submit-info-row">
              <span className="submit-info-label">字数统计</span>
              <span className="submit-info-value">{charCount} / 5000</span>
            </div>
            <div className="submit-info-row">
              <span className="submit-info-label">分类</span>
              <span className="submit-info-value">{selectedCategory || '未选择'}</span>
            </div>
            <div className="submit-info-row">
              <span className="submit-info-label">审核流程</span>
              <span className="submit-info-value">提交后待审核</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
