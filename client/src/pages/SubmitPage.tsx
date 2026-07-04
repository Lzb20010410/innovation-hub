import { Form, Input, Select, Button, Card, message, Tag, Switch, Row, Col } from 'antd';
import { RobotOutlined, SendOutlined, SaveOutlined, FileTextOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { innovationAPI, aiAPI } from '../services/api';
import type { User } from '../App';

const categories = ['流程优化', '技术创新', '产品创意', '管理改善', '降本增效', '安全环保', '数字化转型', '其他'];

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

  const handleSubmit = async (status: string) => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      await innovationAPI.create({ ...values, tags: values.tags?.join(','), status });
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
              style={{ marginTop: 12, borderRadius: 8, border: '1px solid #e9d5ff', color: '#7c3aed', fontWeight: 500 }}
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
